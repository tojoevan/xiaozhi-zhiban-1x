# 智伴 GS705B 内存分析报告

> 采集时间：2026-12-13 23:31（uptime 53min，sair 4.1.9 / xwebd 1.6.2）
> 采集方式：设备侧 `/proc` 直读 + sair 内置内存探针（`[MEM]` / `PHASE` 两路日志）+ `smaps` 解析
> 结论一句话：**56.4MB 的板子，语音引擎一家吃掉 6.6MB 堆，这是厂商出厂设计，不是本项目引入；真正该管的是碎片和"不再新增常驻"。**

---

## 1. 平台上限

| 项 | 值 |
|---|---|
| MemTotal | **57704 KB ≈ 56.4 MB** |
| 存储分区 `/var/upgrade` | 9.8 MB（当前用 2.4 MB / 24%） |
| 内存水位 `min_free_kbytes` | 817 KB（本次会话早先采集；23:31 后设备离线，未复验） |

56MB 内存 + 10MB 系统分区，是 2020 年这批教育硬件的典型配置。这台设备要在其中同时跑：厂商 UI（launcher）、厂商音频/消息服务链、本地唤醒 + 本地前端 ASR、以及我们加的 xwebd + 面板 + 小智云端链路。**预算从出厂就是顶到边的。**

## 2. 总账（23:31 实测）

| 指标 | 数值 | 占 56.4MB |
|---|---|---|
| MemFree（真空闲） | 1500 KB | 2.6% |
| Buffers + Cached（可回收） | 8788 KB（2288 + 6500） | 15.2% |
| Slab（内核） | 9484 KB | 16.4% |
| ├ SReclaimable（可回收） | 2408 KB | — |
| └ SUnreclaim（不可回收） | 7076 KB | — |
| KernelStack | 1096 KB | — |
| PageTables | 560 KB | — |
| VmallocUsed | 7080 KB | — |
| 进程 RSS 合计 | ≈31 MB | — |
| **最大连续块（buddyinfo）** | **32 KB** | — |

⚠️ **进程 RSS 与 Cached 有重叠**（可执行文件的页缓存两边都算），这几个数字**不能相加**当成"已用多少"。

### 进程占用排名（RSS）

| 进程 | RSS | 归属 |
|---|---|---|
| `sair_main` | 10728 KB | 本项目（语音全链路，含厂商 SDK） |
| `launcher` | 10124 KB | 厂商 UI 壳 |
| `msg_server` | 1176 KB | 厂商链 |
| `audio_service` | 1096 KB | 厂商链 |
| `mqtt_handle` | 980 KB | 厂商链 |
| `music_player` / `smart_player` | 836 / 816 KB | 厂商链 |
| `olmedia_service` | 716 KB | 厂商链 |
| `xwebd` + 5 个插件 | ≈1100 KB | 本项目 |

## 3. sair 的 10.9MB 由什么构成（smaps 实测）

| 映射 | 大小 | 说明 |
|---|---|---|
| `[heap]` | **6916 KB**（VMA 6960K，99% 已落地） | 见第 4、5 节 |
| `libduilite_fespl.so` | 696 KB | 引擎代码段（VMA 4912K，模型按需 mmap） |
| `/var/upgrade/sair` | 544 KB | 程序本体 |
| `libauth_ats3605d.so` | 464 KB | 厂商授权库 |
| `libstdc++.so.6.0.19` | 436 KB | C++ 运行时（引擎是 C++ 写的） |
| `[stack:286]` | 628 KB | 主线程栈（预留 2664K） |
| `[anon]` | 340 KB | 匿名映射 |
| `libuClibc` | ≈220 KB | C 库 |
| 其余 14 个线程栈 | ≈164 KB | 共预留约 19MB **虚拟**，落地很少 |

**我们自己写的代码贡献了多少？** 全仓 `malloc/calloc` 约十处，合计 ≈25 KB：

| 分配点 | 大小 |
|---|---|
| `decode_buf`（Opus 解码输出 120ms@48kHz） | 11.5 KB |
| `s32_buf`（int32 转换缓冲） | 3.75 KB |
| `HTTP_MAX_RESPONSE_LEN`（响应体上限） | 8 KB |
| TLS/mbedtls 上下文、播放 ctx | 几 KB |

**结论：opus 与自有缓冲可以忽略，10.9MB 里 6.9MB 堆几乎全是厂商 SDK 内部 `new/malloc`。**

## 4. 初始化阶段归属（sair 4.1.9 打点实测）

`.mem_phase.log` 原文（`dMU` = `mallinfo().uordblks` 增量，即"堆上真正用掉的字节"）：

```
2026-12-13 23:16:17 PHASE audioproc_init      dRSS=+256K  dHeap=+8K    dMU=+0K    mu=15K
2026-12-13 23:16:17 PHASE audio_recorder_init dRSS=+256K  dHeap=+20K   dMU=+15K   mu=15K
2026-12-13 23:16:17 PHASE asr_engine_init     dRSS=+6460K dHeap=+5564K dMU=+5924K mu=5955K
2026-12-13 23:16:17 PHASE wakeup_init         dRSS=+7164K dHeap=+5580K dMU=+5940K mu=5955K
```

| 阶段 | RSS / 堆增量 | 占 6.6MB | 判断 |
|---|---|---|---|
| **`asr_engine_init`** | **+6460K / +5924K** | **≈84%** | 唤醒模型 + VAD + UDA + AEC 在这一次调用里被读入并建起运行时 |
| `wakeup_init`（含上面） | +7164K / +5580K | — | 扣掉 ASR 只剩 **≈176K**：配置解析 + `dlopen` 三个 .so |
| `audio_recorder_init`（opus 编码器） | +256K / +20K | 0.3% | 很轻 |
| `audioproc_init`（本地 AEC/NLMS） | +256K / **+0K** | 0 | **不在堆里**，是 BSS 静态缓冲，首次 touch 才落 RSS |

**关键结论：不是"唤醒"贵。唤醒本身只值 ~920KB 模型 + ~176KB 初始化开销；贵的是同一次 init 里顺带起来的 ASR 引擎与前端处理链。**

运行期另涨约 590KB（协议、连接、音频缓冲），之后横盘：

```
22:21  rss=10120K free=1632K heap=7048K mu=6624K mf=151K
22:25  rss=10848K free=1724K heap=7124K mu=6598K mf=253K
23:01  rss=10944K free=2008K heap=6916K mu=6559K mf=84K
23:31  rss=11024K free=1712K heap=7124K mu=6592K mf=259K
```

`mu` 在 6548~6640K 横盘超过 70 分钟、无单调上涨 → **不是泄漏，是固定成本**。

## 5. 那 5.9MB 花在哪：模型 vs 运行时

模型文件（`/usr/local/resource/duilite/`，全部为 2020-08-11 工厂文件）：

| 文件 | 大小 | 用途 |
|---|---|---|
| `wakeup.bin` | 920 KB | 唤醒词模型 |
| `wakeup_in_malls.bin` | 920 KB | 商场场景唤醒（**本项目未启用**） |
| `vad_aihome_v0.9b.bin` | 551 KB | VAD 人声检测 |
| `vad_bnn.bin` | 170 KB | 神经网络 VAD（出厂配置用的是这个） |
| `UDA_asr_..._v2.bin` | 76 KB | 前端降噪/波束模型 |
| `AEC_..._v0.9.4.bin` | 2.3 KB | AEC 配置 |
| 目录合计 | 2.6 MB | — |

**实测配置只加载 vad_bnn（`DUILITE_VAD_RES=vad_bnn.bin`），不是 vad_aihome/vad 两款都装**：模型文件合计 wakeup 920K + vad_bnn 170K + UDA 76K + AEC 2.3K ≈ **1.17MB**；其余 **≈4.7MB 是引擎运行时**（多通道环形缓冲、FFT/波束成形状态、特征队列、C++ 对象与线程栈）。2026-12-15 拉取 `def_config.bin` 与 `libduilite_fespl.so` 核对。

## 6. 原版固件是不是也一样？（三条证据 + 一处空白）

**结论：是。厂商原版固件读同一份配置、加载同一批 `.bin`，初始化时必须付同一笔账。**

| 证据 | 内容 |
|---|---|
| ① 库与模型全是工厂镜像 | `/usr/lib/libduilite_fespl.so`(2.5MB)、`libdds.so`、`libsair_*.so` 时间戳 `Sep 7 2020`；`/usr/local/resource/duilite/*.bin` 为 `Aug 11 2020`。本项目从未替换其中任何一个字节 |
| ② 出厂默认配置里就写着这套引擎 | `/etc/user/def_config.bin`（2020-09-07）含 `DUILITE_WAKEUP_RES=wakeup.bin`、`DUILITE_VAD_RES=vad_bnn.bin`、`DUILITE_UDA_RES=UDA_asr_..._v2.bin`、`DUILITE_AEC_RES`，**还有我们没用的** `DUILITE_WAKEUP_IN_MALLS_RES=wakeup_in_malls.bin` + `MAIN_WAKE_THRESH_IN_MALLS`。代码里 `wakeup_module.c` 的默认路径是照抄这份配置 |
| ③ 增量发生在闭源库内部 | +5924KB 的 `dMU` 增长发生在 `asr_engine_init()` 调用期间，由 `libduilite_fespl.so` 自己分配，我们的代码在该层只有几句配置赋值 |

**顺带一个重要推论**：原版准备了"商场模式"唤醒（`wakeup_in_malls.bin` + 独立阈值），场景切换意味着两套唤醒模型可能并存或切换加载 —— **原版的内存峰值只会更高，不会更低**。

**空白（不编造）**：原版 assistant 二进制已被多次热更新覆盖，本地也没有工厂 `.img` 镜像，因此**没有原版的实测 RSS**。上文是"同一引擎必然同额"的推断，不是实测值。若能拿到原厂固件包，可刷入后用同一套探针做同口径对比。

## 7. 真正的风险：碎片，不是总量

```
/proc/buddyinfo: order0=223  order1=80  order2=18  order3=1  order4~10=0
→ maxblk = 4K × 2^3 = 32KB
```

| 现象 | 含义 |
|---|---|
| `free 1500~2200K`，`min_free_kbytes 817K` | 空闲量只比水位高 1MB 左右，正常分配都能过 |
| `maxblk 32K` | 任何 >32K 的连续分配都要**先触发直接回收**（direct reclaim） |
| 直接回收阻塞 | 表现为整机停顿、触摸无响应、音频断流 |

**已发生的两次事故与判定**：

1. **20:25 播放中调音量整机卡死** —— 当时 `maxblk` 极小、free 接近水位。判定为**分配失败/等锁导致停摆**，与音量调节无关（面板滑条在未连接时根本不会发请求）。
2. **22:37:36 设备重启** —— `boot_crash_count=0`、sair 为优雅退出、重启前内存处于当日最宽松状态。**排除 OOM 与 mem_tidy 致死**，发起者无日志痕迹，尚未确认是否人工操作。

## 8. 已实施改动（本次相关）

| 提交 | 内容 |
|---|---|
| `9f5fccc` | sair 新增 `mem_probe.c/h`：每 60s 落一行 `[MEM]`（RSS / 堆 used+free / 系统 free、cached、slab、SUnreclaim / buddyinfo 最大连续块）；`build.sh` 链接期探测 `mallinfo()` 可用性（uClibc 若配成 malloc-simple 是空桩，全部返回 0），不可用则退化只记 `[heap] Rss` |
| `29f9fac` | sair 4.1.9：四对阶段打点（`wakeup_init` / `asr_engine_init` / `audio_recorder_init` / `audioproc_init`）；`begin/end` 改**快照栈（深度 8）**以支持嵌套；阶段行写独立 `.mem_phase.log`（32KB 滚动），不与周期行混写 |
| `7a72efb` | `mem_tidy.sh`：条件式内存整理 + 电池日志轮转 |
| `91b3d0d` | 面板新增「内存探针」卡 + `/api/memory/probe`；日志/探针轮询降频；SSE 仅在对应页签且页面可见时连接 |

### mem_tidy.sh 策略

| 参数 | 值 | 理由 |
|---|---|---|
| 触发条件 | `maxblk < 128K` **或** `free < 900K` | 只在真紧张时动手 |
| 动作 | `drop_caches(3)` → `compact_memory(1)` | **实测仅 compact 无效**（碎片无法搬迁），必须先释放页缓存；drop 后能把大块合到 256K |
| 最小间隔 | 1800s | 避免周期性清空页缓存导致 squashfs 反复回读、CPU 抖动 |
| 巡检间隔 | 600s | — |
| 幂等 | `start` 扫 `/proc/*/cmdline` 找 `loop` 实例 | 开机钩子与手动启动不会起两份 |
| 附加 | `trim_charge_log()`：>200KB 裁到 100KB 并删 `.old` | 插件阈值 2MB 且轮转后留一份，最坏占 4MB/9.8MB 分区 |

### 顺带瘦身

- `/var/upgrade` 清理 1.9MB 重复二进制（`sair_backup`、`sair.bak_20261212`、`xwebd_old`）：34% → 14%（热更新后因新增回滚兜底回到 24%）。
- 核实 `sair_backup` **不是恢复备份**：它是 xwebd 部署瞬时回滚的产物（`xwebd.c:1886`），`boot_watchdog.sh:76` 紧急回退时反而会删掉它。

## 9. 用户态可优化清单（实测后判定）

| 项 | 实测 | 判定 |
|---|---|---|
| `mqtt_custom_server` 单核占用 | 13.3%（Δ979 ticks / 73.4s） | **不动**：持 `/dev/watchdog`（fd 11）+ touch + LED，杀了会触发整机复位 |
| 面板→设备 HTTP 不复用 | TIME_WAIT 43、CLOSE_WAIT 4、TCP slab ≈484KB | **暂缓**：真解是给 xwebd 加 keep-alive，需重编主程序+重启，收益仅几十 KB |
| `xwplug-usb` 插件 | ≈150KB | **保留**：`app.js` 的 USB 模式显示/重选、`usb_lun` 存储卡开关都挂在该插件条目上，卸了三个功能全丢 |
| demo 插件 | 已卸载，插件 6 → 5 | 省 ≈80KB |
| `charge_log.csv` | 已加轮转 | 最坏占用从 4MB 降到 100KB |
| 厂商链 `launcher`/`msg_server`/`audio_service` | 合计 ≈13MB | **不动**：改任一处都可能破坏开机链与看门狗关系 |
| `launcher` 替换实验（2026-12-15 22:36） | 实测 RSS **10.2–12.9MB**（重启后 10.2MB）；SIGTERM 后 VSZ 39.8M→16.8M、RSS→10.2MB 但进程不退出；**kill -9 后整机重启**（uptime 归零、launcher 以新 PID 重拉） | **不可直接杀**：manager 以 launcher 存活为系统前提。要拿这 10MB 必须替换 launcher 本体并满足 manager 的重启/心跳策略，属高风险大改，暂不做 |

## 10. 还能压的边界

1. **sair 自身**：只剩 ~25KB 自有分配，继续压没有意义。
2. **那 5.9MB（已更正）**：反汇编 `libsair_asr.so`(19KB 包装层) 发现 `asr_engine_init(asr_config_t*)` **完全忽略传入结构体**，自己用 `get_config()` 读 `def_config.bin`（`DUILITE_*_RES`、`MAJOR_CONFIG`、`DCHECK_CONFIG` 为 16 位标志串、`MAIN_WAKE_WORD/THRESH`、`LOCAL_COMMAND_*`、`malls_mode`）。所以改 sair 源码里 `asr_cfg` 无效；而模型文件仅 ≈1.17MB（且 wakeup 必需），**≈4.7MB 是 `libduilite_fespl.so` 内部堆**（闭源引擎运行时，配置项多为功能开关而非内存开关）。结论：A 方向收益从"最多 5.9MB"下调为"最多 ~1MB 且需动闭源引擎/配置，性价比低"。
3. **内核 slab**：`SUnreclaim 7076KB` 是大头，但来自厂商内核模块与网络栈，用户态改不动。
4. **碎片**：只能靠 `mem_tidy` 周期性整合，无法根治（无法给内核加 CMA/预留区）。

## 11. 观测手册

```bash
# 周期指标（每 60s 一行）
tail -3 /var/upgrade/.mem_probe.log

# 初始化阶段归属（每次 init 四行）
cat /var/upgrade/.mem_phase.log

# 当前碎片与水位
cat /proc/buddyinfo; grep -E 'MemFree|Slab|SUnreclaim' /proc/meminfo

# 整理脚本状态与动作记录
sh /var/upgrade/mem_tidy.sh status
tail -20 /var/upgrade/.mem_tidy.log
```

面板入口：设备管理页 → 「内存探针」卡（60s 一次，仅该页签可见时轮询）。
接口：`GET /api/memory/probe`（解析 `.mem_probe.log` 尾行，13 项指标）。

`[MEM]` 周期行字段：`rss / vsz / heap=已用/映射 / free / cached / slab / sunrec / maxblk / procs / mu / mf / are`
- `mu` = `mallinfo().uordblks`（堆上已用），`mf` = `fordblks`（堆内空闲），`are` = `arena`。
- `mu` 持续单调上涨才叫泄漏；横盘属正常抖动。

## 12. 待决 / 未解

- **22:37:36 那次重启的发起者**仍未确认（无 trace），若为人工重启则此条可关闭。
- **原版固件实测基线**缺失（无工厂镜像）。
- **`asr_engine_init` 配置开关**未探查，是否值得逆向尚未决策。
- 设备 load average 长期在 5~6（23:31 采集值 5.87），与 `mqtt_custom_server` 13.3% 单核占用是否相关**未做基线对比**，暂不下结论。

## 13. B 方案（替换 launcher + 防复位）可行性（2026-12-15 23:20 静态分析）

**结论：技术可行，且有一个比 mount rootfs 更安全的注入点；真实可省约 8–9MB（不是 13MB），代价是自研轻量 UI/或接受无屏。**

### 13.1 launcher 内存实测（PSS，pid 183）
- 总 RSS 10208K / PSS 9343K；匿名映射 7272K（4.2M+1.5M+1.5M，GL/界面缓存类）+ heap 496K + 库约 1.5M（libgui/libfft/libcommonui 等）。
- 替换为极简程序（几百 KB）后**净省约 8–9MB**（≈56MB 的 15%）。

### 13.2 复位根因与补丁点（manager 反汇编）
- manager(15KB) 内**唯一一处 reboot**：`0x12e04 bl system("reboot")`，位于 waitpid 线程（0x12cd0 循环 `waitpid(-1,~0)`）。
- 判定：`tst status,#127` 非 0（被信号杀死/异常）→ 打印 `exited abnormally,so reboot system` → 查全局标志（0x23728 偏移处）为 0 就执行 reboot；正常退出（exit 0）不触发。
- 最小补丁：把 `0x12e04` 的 `bl system` 改为 NOP（`e1a00000`），或把该处字符串 `reboot` 改为无害命令。喂狗线程（0x1149c：`check_soft_watchdogs`+写 `/dev/watchdog`）完全不动，无交接风险。

### 13.3 注入路径（不需要改只读 rootfs）
- `/etc/init.d/rcS` 第 45 行 `export PATH=/var/upgrade:$PATH` 在第 68 行调用 `manager` **之前**。
- ⇒ 在 `/var/upgrade/` 放一个同名 `manager`（shell wrapper）即可在真 manager 启动前执行：可 `mount --bind /var/upgrade/launcher_new /usr/bin/launcher`（已实测 busybox mount --bind 可用）再 `exec /var/upgrade/manager_patched`。
- 推论：只要开机即换成自己的 launcher，**正常运行时甚至不改 manager 也能不重启**（stub 常驻不退出）；manager 补丁的作用是"stub 崩溃/被 kill 时不让整机复位"。

### 13.4 替换 launcher 需要满足
- 现有库存 `device/assistant/include/reverse/applib_api.h`（applib_init/register_app/get_msg/dispatch_msg/start_service 等已逆向），可直接写最小 app：注册为 `launcher` → `applib_init` + 消息循环（get_msg/dispatch_msg）常驻。
- 界面需自绘（fb0 800×480 RGB565 + /dev/input 触摸）或直接放弃屏幕只做"注册+保活"（保留语音/电台/面板，不动其他组件）。
- 会丢失的原版功能：开机/关机画面、音量条、设备端 WiFi 设置、屏显对话反馈、部分系统弹窗——需接受再由面板/xwebd 接管。

### 13.5 风险与回滚
- 最大风险：wrapper 或补丁后的 manager 启动失败 → 没人喂狗 50s 看门狗复位循环。缓解：wrapper 内做"存活标记 + 连续 3 次短命启动即回退到 /usr/bin/manager 并撤下注入"（复用 boot_watchdog.sh 思路）；原始 `/usr/bin/manager` 与 `/usr/bin/launcher` 保留不动。
- 次要风险：stub 未按 applib 协议应答同步消息/未注册成功 → manager 日志报错或重复拉起；需实测确认。
- 建议分两步：B1 先只做 manager wrapper+补丁、kill launcher 实测（验证不重启+free 增加约 8–9MB，屏幕可能静止）；确认后再做 B2 自研轻量 UI。
