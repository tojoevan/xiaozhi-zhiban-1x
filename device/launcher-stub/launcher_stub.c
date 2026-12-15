/* Minimal launcher stub for B plan (register + keepalive + simple fb UI) */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>
#include <stdint.h>
#include <unistd.h>
#include <signal.h>
#include <fcntl.h>
#include <time.h>
#include <errno.h>
#include <sys/stat.h>
#include <sys/mman.h>
#include <sys/mount.h>
#include "applib_api.h"

extern int applib_register_app(const char *appname);
extern int applib_unregister_app(const char *appname);

#define FB_W 800
#define FB_H 480

static volatile sig_atomic_t g_run = 1;
static void on_term(int sig) { (void)sig; g_run = 0; }

static void logmsg(const char *fmt, ...)
{
    FILE *f = fopen("/var/upgrade/launcher_stub.log", "a");
    if (!f) return;
    time_t t = time(NULL);
    struct tm tmv;
    localtime_r(&t, &tmv);
    fprintf(f, "[%02d:%02d:%02d] ", tmv.tm_hour, tmv.tm_min, tmv.tm_sec);
    va_list ap;
    va_start(ap, fmt);
    vfprintf(f, fmt, ap);
    va_end(ap);
    fputc('\n', f);
    fclose(f);
}

struct glyph { char c; uint8_t rows[7]; };
static const struct glyph g_font[] = {
    {' ', {0, 0, 0, 0, 0, 0, 0}},
    {'-', {0, 0, 0, 0x1F, 0, 0, 0}},
    {'0', {0x0E, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0E}},
    {'1', {0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E}},
    {'2', {0x0E, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1F}},
    {'3', {0x1F, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0E}},
    {'4', {0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02}},
    {'5', {0x1F, 0x10, 0x1E, 0x01, 0x01, 0x11, 0x0E}},
    {'6', {0x06, 0x08, 0x10, 0x1E, 0x11, 0x11, 0x0E}},
    {'7', {0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08}},
    {'8', {0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E}},
    {'9', {0x0E, 0x11, 0x11, 0x0F, 0x01, 0x02, 0x0C}},
    {'A', {0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11}},
    {'B', {0x1E, 0x11, 0x11, 0x1E, 0x11, 0x11, 0x1E}},
    {'D', {0x1C, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1C}},
    {'E', {0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x1F}},
    {'H', {0x11, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11}},
    {'I', {0x0E, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E}},
    {'N', {0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11}},
    {'R', {0x1E, 0x11, 0x11, 0x1E, 0x14, 0x12, 0x11}},
    {'X', {0x11, 0x11, 0x0A, 0x04, 0x0A, 0x11, 0x11}},
    {'Y', {0x11, 0x11, 0x0A, 0x04, 0x04, 0x04, 0x04}},
    {'Z', {0x1F, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1F}},
};

static uint16_t *g_fb = NULL;

static void fb_fill(uint16_t color)
{
    if (!g_fb) return;
    for (int i = 0; i < FB_W * FB_H; i++) g_fb[i] = color;
}

static void fb_text(int x, int y, int scale, uint16_t color, const char *s)
{
    if (!g_fb) return;
    for (; *s; s++) {
        char ch = *s;
        if (ch >= 'a' && ch <= 'z') ch -= 32;
        const struct glyph *g = NULL;
        for (size_t i = 0; i < sizeof(g_font) / sizeof(g_font[0]); i++) {
            if (g_font[i].c == ch) { g = &g_font[i]; break; }
        }
        if (g) {
            for (int row = 0; row < 7; row++) {
                uint8_t bits = g->rows[row];
                for (int col = 0; col < 5; col++) {
                    if (bits & (1 << (4 - col))) {
                        int px = x + col * scale, py = y + row * scale;
                        for (int dy = 0; dy < scale; dy++) {
                            if (py + dy < 0 || py + dy >= FB_H) continue;
                            for (int dx = 0; dx < scale; dx++) {
                                if (px + dx >= 0 && px + dx < FB_W)
                                    g_fb[(py + dy) * FB_W + px + dx] = color;
                            }
                        }
                    }
                }
            }
        }
        x += 6 * scale;
    }
}

static int fb_draw_ui(void)
{
    int fd = open("/dev/fb0", O_RDWR);
    if (fd < 0) {
        logmsg("fb open failed errno=%d", errno);
        return -1;
    }
    void *m = mmap(NULL, FB_W * FB_H * 2, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
    if (m == MAP_FAILED) {
        logmsg("fb mmap failed errno=%d", errno);
        close(fd);
        return -1;
    }
    g_fb = (uint16_t *)m;

    /* dark navy bg, cyan title, gray subtitle */
    fb_fill(0x0841);
    const char *title = "ZHIBAN 1X";
    int ts = 6;
    int tw = (int)strlen(title) * 6 * ts - ts;
    fb_text((FB_W - tw) / 2, 180, ts, 0x07FF, title);
    const char *sub = "READY";
    int ss = 2;
    int sw = (int)strlen(sub) * 6 * ss - ss;
    fb_text((FB_W - sw) / 2, 290, ss, 0x8C71, sub);
    munmap(m, FB_W * FB_H * 2);
    g_fb = NULL;
    close(fd);
    return 0;
}

int main(int argc, char **argv)
{
    const char *name = getenv("STUB_NAME");
    if (!name || !name[0]) name = "launcher";

    logmsg("boot pid=%d argc=%d name=%s argv0=%s", (int)getpid(), argc, name, argc > 0 ? argv[0] : "(null)");
    mkdir("/dev/mqueue", 0755);
    mount("none", "/dev/mqueue", "mqueue", 0, NULL);

    signal(SIGTERM, on_term);
    signal(SIGINT, on_term);
    signal(SIGHUP, SIG_IGN);
    signal(SIGPIPE, SIG_IGN);

    int fbret = fb_draw_ui();
    logmsg("fb_draw_ui=%d", fbret);

    int reg = applib_register_app(name);
    logmsg("pre applib_register_app(%s)=%d errno=%d", name, reg, errno);

    int ret = applib_init(argc, argv);
    logmsg("applib_init(argc=%d argv0=%s)=%d errno=%d", argc, argc > 0 ? argv[0] : "(null)", ret, errno);
    if (!ret) {
        logmsg("applib_init failed, stay alive without applib");
        while (g_run) sleep(1);
        return 0;
    }

    while (g_run) {
        char buf[1024];
        int n = get_msg(buf);
        if (n > 0) {
            dispatch_msg(buf);
        } else {
            usleep(200000);
        }
    }

    applib_unregister_app(name);
    applib_quit();
    logmsg("exit clean");
    return 0;
}
