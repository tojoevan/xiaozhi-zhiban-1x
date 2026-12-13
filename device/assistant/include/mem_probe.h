#ifndef MEM_PROBE_H
#define MEM_PROBE_H

#include <stdint.h>

/* 内存探针: 周期性把「系统内存 + 自身堆」写成一行落到 /var/upgrade/.mem_probe.log,
 * 同时在 plog 里打一条 [MEM] 便于面板直接看。
 * 目的: 设备只有 57MB 内存, 需要趋势数据判断卡死是整机停摆还是本进程问题(2026-12-13)。 */

/* 周期探针(由 watchdog 线程每 60s 调用一次) */
void mem_probe_tick(void);

/* 关键路径打点: begin 记录当前快照, end 打印与快照的差值 + 标签 */
void mem_probe_begin(void);
void mem_probe_end(const char *tag);

/* 读自身 [heap] 驻留 KB(无堆映射返回 0) */
int mem_probe_heap_rss_kb(void);

#endif
