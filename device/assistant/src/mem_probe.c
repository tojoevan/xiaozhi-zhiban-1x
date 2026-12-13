/**
 * @file mem_probe.c
 * @brief 内存探针: 周期快照 + 关键路径差值打点
 *
 * 背景: GS705B 只有 57MB 内存, 空闲常年在 1~4MB, 2026-12-13 出现过播放中调音量导致
 * 整机停摆(看门狗复位)。设备没有 /proc/last_kmsg, dmesg 又被厂商日志两分钟冲掉,
 * 所以必须自己留现场。
 *
 * 落盘: /var/upgrade/.mem_probe.log (超过 128KB 只保留尾部 16KB)
 * 日志: 同内容打一条 [MEM] 到 plog, 面板日志页可直接看
 */

#include "mem_probe.h"
#include "plog.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <dirent.h>
#include <sys/stat.h>
#include <time.h>

#ifdef HAVE_MALLINFO
#include <malloc.h>
#endif

#define PROBE_PATH      "/var/upgrade/.mem_probe.log"
#define PROBE_MAX_SIZE  (128 * 1024)
#define PROBE_KEEP_SIZE (16 * 1024)

typedef struct
{
    int rss_kb;
    int vsz_kb;
    int heap_rss_kb;
    int heap_size_kb;
    int mu_kb;
    int mf_kb;
    int arena_kb;
} probe_self_t;

static probe_self_t g_last;

/* ---- /proc 解析工具 ---- */

static int read_meminfo_kb(const char *key)
{
    FILE *f = fopen("/proc/meminfo", "r");
    char line[200];
    int v = -1;
    size_t klen = strlen(key);

    if (!f)
        return -1;

    while (fgets(line, sizeof(line), f))
    {
        if (strncmp(line, key, klen) == 0 && line[klen] == ':')
        {
            sscanf(line + klen + 1, " %d", &v);
            break;
        }
    }
    fclose(f);
    return v;
}

/* 最大连续可分配块 KB: 读 buddyinfo 里 Normal 区, 找最高非空 order(每页 4KB) */
static int buddy_max_block_kb(void)
{
    FILE *f = fopen("/proc/buddyinfo", "r");
    char line[300];
    int best = 0;

    if (!f)
        return 0;

    while (fgets(line, sizeof(line), f))
    {
        /* 行格式: "Node 0, zone   Normal    285     26     25 ..." —— zone 名后面才是块数,
         * 直接跳过 zone 名定位第一个数字(order0 的块数), 避免把 "Normal" 当数字解析(得 0)。 */
        char *p = strstr(line, "zone");
        int order = 0, n = 0, off = 0;
        if (!p)
            continue;
        p = strpbrk(p, "0123456789");
        if (!p)
            continue;
        while (order < 11)
        {
            int used = 0;
            if (sscanf(p + off, " %d%n", &n, &used) != 1)
                break;
            off += used;
            if (n > 0)
                best = 4 << order; /* 1<<order 页, 每页 4KB */
            order++;
        }
        break; /* 只有一个 zone */
    }
    fclose(f);
    return best;
}

static int proc_count(void)
{
    DIR *d = opendir("/proc");
    struct dirent *e;
    int n = 0;

    if (!d)
        return 0;
    while ((e = readdir(d)))
    {
        char *p = e->d_name;
        int all_digit = (*p != '\0');
        while (*p)
        {
            if (*p < '0' || *p > '9')
            {
                all_digit = 0;
                break;
            }
            p++;
        }
        if (all_digit)
            n++;
    }
    closedir(d);
    return n;
}

static int self_heap_rss_kb(int *heap_size_kb)
{
    FILE *f = fopen("/proc/self/smaps", "r");
    char line[256];
    int in_heap = 0, rss = 0;
    int size_kb = 0;

    if (heap_size_kb)
        *heap_size_kb = 0;
    if (!f)
        return 0;

    while (fgets(line, sizeof(line), f))
    {
        if (strchr(line, '-') && strstr(line, "[heap]"))
        {
            in_heap = 1;
            continue;
        }
        if (!in_heap)
            continue;
        if (strncmp(line, "Size:", 5) == 0)
            sscanf(line + 5, " %d", &size_kb);
        else if (strncmp(line, "Rss:", 4) == 0)
        {
            sscanf(line + 4, " %d", &rss);
            break; /* Size/Rss 相邻, 取到 Rss 就够 */
        }
    }
    fclose(f);
    if (heap_size_kb)
        *heap_size_kb = size_kb;
    return rss;
}

static void read_self(probe_self_t *s)
{
    FILE *f = fopen("/proc/self/status", "r");
    char line[256];

    memset(s, 0, sizeof(*s));
    if (f)
    {
        while (fgets(line, sizeof(line), f))
        {
            if (strncmp(line, "VmSize:", 7) == 0)
                sscanf(line + 7, " %d", &s->vsz_kb);
            else if (strncmp(line, "VmRSS:", 6) == 0)
                sscanf(line + 6, " %d", &s->rss_kb);
        }
        fclose(f);
    }

    s->heap_rss_kb = self_heap_rss_kb(&s->heap_size_kb);

#ifdef HAVE_MALLINFO
    {
        struct mallinfo mi = mallinfo();
        s->mu_kb = mi.uordblks / 1024;
        s->mf_kb = mi.fordblks / 1024;
        s->arena_kb = mi.arena / 1024;
    }
#endif
}

/* ---- 落盘 ---- */

static void probe_rotate(void)
{
    struct stat st;
    if (stat(PROBE_PATH, &st) != 0 || st.st_size <= PROBE_MAX_SIZE)
        return;

    char *buf = (char *)malloc(PROBE_KEEP_SIZE + 1);
    if (!buf)
    {
        FILE *f = fopen(PROBE_PATH, "w");
        if (f)
            fclose(f);
        return;
    }

    FILE *f = fopen(PROBE_PATH, "rb");
    size_t got = 0;
    if (f)
    {
        long off = (long)(st.st_size - PROBE_KEEP_SIZE);
        if (off < 0)
            off = 0;
        fseek(f, off, SEEK_SET);
        got = fread(buf, 1, PROBE_KEEP_SIZE, f);
        fclose(f);
    }
    buf[got] = '\0';

    /* 从第一个换行之后开始, 避免留下半行 */
    char *nl = strchr(buf, '\n');
    const char *keep = nl ? nl + 1 : buf;

    f = fopen(PROBE_PATH, "w");
    if (f)
    {
        fputs(keep, f);
        fclose(f);
    }
    free(buf);
}

static void probe_append(const char *payload)
{
    time_t now = time(NULL);
    struct tm tmv;
    char stamp[32];

    localtime_r(&now, &tmv);
    strftime(stamp, sizeof(stamp), "%Y-%m-%d %H:%M:%S", &tmv);

    probe_rotate();

    FILE *f = fopen(PROBE_PATH, "a");
    if (f)
    {
        fprintf(f, "%s %s\n", stamp, payload);
        fclose(f);
    }
}

/* ---- 对外接口 ---- */

void mem_probe_tick(void)
{
    probe_self_t s;
    char payload[384];
    int up_s = 0;
    int free_kb, cached_kb, slab_kb, sunrec_kb;

    {
        FILE *f = fopen("/proc/uptime", "r");
        if (f)
        {
            double up = 0;
            if (fscanf(f, "%lf", &up) == 1)
                up_s = (int)up;
            fclose(f);
        }
    }

    read_self(&s);
    g_last = s;

    free_kb = read_meminfo_kb("MemFree");
    cached_kb = read_meminfo_kb("Cached");
    slab_kb = read_meminfo_kb("Slab");
    sunrec_kb = read_meminfo_kb("SUnreclaim");

    snprintf(payload, sizeof(payload),
             "up=%ds rss=%dK vsz=%dK heap=%dK/%dK free=%dK cached=%dK slab=%dK sunrec=%dK maxblk=%dK procs=%d mu=%dK mf=%dK are=%dK",
             up_s, s.rss_kb, s.vsz_kb, s.heap_rss_kb, s.heap_size_kb,
             free_kb, cached_kb, slab_kb, sunrec_kb,
             buddy_max_block_kb(), proc_count(),
             s.mu_kb, s.mf_kb, s.arena_kb);

    PLOG_I("MEM", "%s", payload);
    probe_append(payload);
}

void mem_probe_begin(void)
{
    read_self(&g_last);
}

void mem_probe_end(const char *tag)
{
    probe_self_t now;
    int d_rss, d_heap;

    read_self(&now);
    d_rss = now.rss_kb - g_last.rss_kb;
    d_heap = now.heap_rss_kb - g_last.heap_rss_kb;

    PLOG_I("MEM", "[%s] dRSS=%+dK dHeap=%+dK rss=%dK heap=%dK mu=%dK",
           tag ? tag : "?", d_rss, d_heap, now.rss_kb, now.heap_rss_kb, now.mu_kb);

    g_last = now;
}

int mem_probe_heap_rss_kb(void)
{
    return self_heap_rss_kb(NULL);
}
