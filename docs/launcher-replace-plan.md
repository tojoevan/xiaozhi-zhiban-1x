# B 方案：替换 launcher 释放 8–9MB（方案 + 操作手册 + 兜底）

> 前提：不改动 `/usr/bin/manager`、`/usr/bin/launcher`（都在 squashfs 只读分区）。
> 所有新增物只放 `/var/upgrade`（nand0p5，vfat，可写；开机由 rcS 自动挂载）。
> 目标：用极简程序顶替 launcher（实测 launcher RSS 10.2MB / PSS 9.34MB），净省约 8–9MB。

---

## 0. 原理与注入点

1. **rcS 顺序**（`/etc/init.d/rcS`）：
   - 第 44–45 行：`export LD_LIBRARY_PATH=/var/upgrade:$LD_LIBRARY_PATH`；`export PATH=/var/upgrade:$PATH`
   - 第 64 行：`mount_varlib`
   - 第 68/74 行：`manager &>/dev/ttyprintk &`
   - 第 77 行：`/etc/test.sh &`（→ `/var/upgrade/test.sh`，启动 telnetd、xwebd、sair、mem_tidy 等）
2. 因此：**在 `/var/upgrade/` 放一个名为 `manager` 的可执行文件（wrapper）**，rcS 调 `manager` 时就会先执行它；wrapper 用 `mount --bind` 把自研 launcher 盖到 `/usr/bin/launcher`（只读目标也能 bind，已实测 busybox `mount --bind` 可用），再 `exec` 真 manager。
3. **manager 补丁点**（仅防异常退出复位，非启动必需）：
   - `manager`（15256B）中唯一一处 `reboot` 在 `0x12e04`：waitpid 线程里，子进程 `status & 0x7f != 0`（被信号杀死）→ 打印 `exited abnormally,so reboot system` → 若全局标志（0x23728）为 0 执行 `system("reboot")`；正常退（exit 0）不触发。
   - 最小补丁：把 `0x12e04` 的 `bl system`（`ebfffe68`）改为 NOP（`e1a00000`）。
   - **喂狗线程（0x1149c：`check_soft_watchdogs` + 写 `/dev/watchdog`）完全不动**，不存在喂狗交接空档。
4. 启动后替换了 launcher，只要 stub 常驻不退出，**不打 manager 补丁也不会重启**；补丁只用于 stub 崩溃/被 kill 时不整机复位。

---

## 1. 文件清单（全部在 `/var/upgrade`）

| 文件 | 作用 | 阶段 |
|---|---|---|
| `manager` | 开机 wrapper（shell）：兜底判断 → 注入 → `exec` 真 manager | S0 起 |
| `manager_wrapper.log` | wrapper 启动日志（确认是否命中） | S0 起 |
| `DISABLE_B` | 旗标文件：存在则 wrapper 跳过一切注入、直接跑原版 manager | S0 起 |
| `launcher_new` | 自研轻量 launcher（先只注册+保活，后加 UI） | S1 起 |
| `manager_patched` | 打了 NOP 补丁的 manager | S2 起 |
| `manager.orig`、`launcher.orig` | 原厂二进制备份（只作核对/回退手动用，不参与启动） | 建议 |

启动尾数：`.boot_happened`、`.boot_alive_marker`、`.boot_crash_count` 已在用（见 `boot_watchdog.sh`）。

---

## 2. 兜底措施（四层）

### 2.1 零侵入
只读 rootfs 一个字节都不改；所有产物都在 `/var/upgrade`。回退 = 开启 `DISABLE_B`（或删除 `/var/upgrade/manager`）。

### 2.2 自动回退（3 次短命启动）
复用 `boot_watchdog.sh` 的标记法（不依赖时钟）：
- 每次启动 wrapper 先看 `.boot_alive_marker` 是否存在：
  - 存在 → 上次启动活过了 120s，清掉标记、计数器归零；
  - 不存在且 `.boot_happened` 存在 → 上次短命，`.boot_crash_count` +1；
  - 首次启动 → 不动。
- 每次启动 touch `.boot_happened`，后台 `(sleep 120 && touch .boot_alive_marker) &`。
- 若 `.boot_crash_count >= 3`：wrapper 自动写 `DISABLE_B`，以后直接走原版。
- 为什么有效：manager 启动失败时不喂狗，看门狗约 50s 复位 < 120s，存活标记永远写不出来，计数必然累加。
- 注意：这套计数与 `boot_watchdog.sh` 现有逻辑共用文件；实施时把归零/计数规则对齐，不要另起一套同名文件互相清掉。

### 2.3 手动禁用开关 `DISABLE_B`
- wrapper 第一行判断：`[ -f /var/upgrade/DISABLE_B ]` → 记日志 → `exec /usr/bin/manager "$@"`（不 bind、不补丁）。
- 设备在线时创建方式（设备 IP `192.168.1.19`）：
  ```bash
  # 方式 A：直接走 xwebd 原始上传接口（任何文件均可，空文件/纯文本）
  printf 'disable\n' > /tmp/DISABLE_B
  curl -s -X POST "http://192.168.1.19:8080/api/upload?path=/var/upgrade" \
       -H "Content-Type: application/octet-stream" -H "X-Filename: DISABLE_B" \
       --data-binary @/tmp/DISABLE_B
  # 校验
  curl -s "http://192.168.1.19:8080/api/files?path=/var/upgrade" | head -c 300
  ```
  - 面板/网页：设备管理页 → 文件管理 → 上传到 `/var/upgrade`，文件名填 `DISABLE_B`（面板 `/api/files/upload` 会把 multipart 转成上面的 raw 上传）。
  - 注意：xwebd 的 `/api/files/upload` 只收 multipart（`-F`）；`/api/upload` 收 `application/octet-stream` + `X-Filename`。`DISABLE_B` 走 `/api/upload` 最稳。
  - 也可以经 `python3 /tmp/devsh.py "touch /var/upgrade/DISABLE_B"`（devsh 是临时工具，长期以 xwebd 上传为准）。
  - 删除旗标恢复注入：`curl -s -X DELETE "http://192.168.1.19:8080/api/files?path=/var/upgrade/DISABLE_B"`（插件 `files/delete` 路由；若失败用 devsh `rm`）。
- 物理兜底：内核 cmdline `console=ttyS5,115200`，inittab 在 `/dev/console` 开 shell；接串口线可进 shell 删/建旗标或改名 `manager`。

### 2.4 wrapper 自身安全
- 纯 POSIX sh，几行；本地 `sh -n`、设备上以 `B_MANAGER_BIN=/bin/echo` 干跑验证。
- 注入步骤全部 `|| true`；最后无条件 `exec "${B_MANAGER_BIN:-/usr/bin/manager}" "$@"`。
- 所有文件 LF 换行（vfat 上 CRLF 会导致 `#!/bin/sh\r` 报 not found）。

### 2.5 灰度顺序
| 阶段 | 做什么 | 成功判据 | 失败时 |
|---|---|---|---|
| **S0** | 只放 wrapper（只写日志 + `exec /usr/bin/manager`），重启一次 | `/var/upgrade/manager_wrapper.log` 出现启动行；系统正常回归 | wrapper 未命中 → 什么都没变；出错 → 看门狗复位 + 120s 计数，3 次后 S0 wrapper 自身仍应能 exec 原版（代码极简） |
| **S1** | wrapper 增加 `mount --bind /var/upgrade/launcher_new /usr/bin/launcher`；launcher_new 为“注册+保活”stub（manager 仍原版） | 开机存活、`pidof launcher` 是 stub、free 增加 ~8–9MB 且 3 分钟不涨 | stub 崩溃：原版 manager 会 reboot；改回 `DISABLE_B` 或去掉 bind 行重试。因此建议 S1 同步部署 S2 补丁或先只在单次会话手动验证 |
| **S2** | wrapper 再 `mount --bind /var/upgrade/manager_patched /usr/bin/manager`（或直接 `exec /var/upgrade/manager_patched`） | kill stub 后系统不重启，10 分钟存活；确认日志 | 自动计数 3 次后 `DISABLE_B` 自动置位 |

> 安全建议：S1 与 S2 一起做但保留 `DISABLE_B` 预设？更稳：先把 S2 的 `manager_patched` 放进去，但 wrapper 默认只执行原版；验证 stub 常驻稳定后再 `touch .enable_patch`。文档按 S0→S1→S2 三步，实际可合步但必须留 `DISABLE_B`。

---

## 3. 具体步骤

### S0：验证 PATH 注入（最小验证，零功能改动）

**3.1 本地写 wrapper**（`/tmp/manager`；注意 LF 换行）：

```sh
#!/bin/sh
# /var/upgrade/manager - B plan wrapper (S0: log + exec original manager)
UPG=/var/upgrade
LOG=$UPG/manager_wrapper.log
echo "wrapper start uptime=$(cut -d' ' -f1 /proc/uptime 2>/dev/null) args=$*" >> "$LOG" 2>/dev/null

# dry-run 支持：B_MANAGER_BIN=/bin/echo /var/upgrade/manager foo
if [ -n "$B_MANAGER_BIN" ]; then
    exec "$B_MANAGER_BIN" "$@"
fi

if [ -f "$UPG/DISABLE_B" ]; then
    echo "DISABLE_B present -> bypass injection" >> "$LOG" 2>/dev/null
    exec /usr/bin/manager "$@"
fi

# 独立启动计数（不共用 boot_watchdog.sh 的 .boot_* 文件）
# 阈值=2：抢在 boot_watchdog.sh 的 3 次紧急回退之前禁用注入，避免误删 sair/xwebd
B_ALIVE="$UPG/.b_boot_alive"
B_HAPPEN="$UPG/.b_boot_happened"
B_CNT="$UPG/.b_boot_crash_count"
if [ -f "$B_ALIVE" ]; then
    rm -f "$B_ALIVE"
    echo 0 > "$B_CNT"
elif [ -f "$B_HAPPEN" ]; then
    c=$(cat "$B_CNT" 2>/dev/null || echo 0)
    case "$c" in *[!0-9]*) c=0 ;; esac
    c=$((c + 1))
    echo "$c" > "$B_CNT"
    if [ "$c" -ge 2 ]; then
        echo "short-boot x$c -> auto DISABLE_B, exec original manager" >> "$LOG" 2>/dev/null
        touch "$UPG/DISABLE_B"
        exec /usr/bin/manager "$@"
    fi
else
    echo 0 > "$B_CNT"
fi
touch "$B_HAPPEN"
( sleep 120 && touch "$B_ALIVE" ) >/dev/null 2>&1 &

# ===== S1 注入点（S0 留空）=====
# [ -x "$UPG/launcher_new" ] && mount --bind "$UPG/launcher_new" /usr/bin/launcher || true
# ===== S2 注入点（S0 留空）=====
# [ -f "$UPG/manager_patched" ] && mount --bind "$UPG/manager_patched" /usr/bin/manager || true

exec /usr/bin/manager "$@"
```

**3.2 上传**：

```bash
# 设备 xwebd 在 192.168.1.19:8080
curl -s -X POST "http://192.168.1.19:8080/api/upload?path=/var/upgrade" \
  -H "Content-Type: application/octet-stream" -H "X-Filename: manager" \
  --data-binary @/tmp/manager
curl -s "http://192.168.1.19:8080/api/files?path=/var/upgrade" | head -c 400   # 确认出现 manager
```

**3.3 干跑**（不重启，验证脚本可执行、逻辑正确）：

```bash
python3 /tmp/devsh.py "ls -l /var/upgrade/manager; sh -n /var/upgrade/manager; B_MANAGER_BIN=/bin/echo /var/upgrade/manager testarg; tail -3 /var/upgrade/manager_wrapper.log"
```
期望输出 `testarg` 且日志有 `wrapper start ... args=testarg`。

**3.4 重启验证**：
```bash
python3 /tmp/devsh.py "sync; reboot"
# 等待 ~60-90s，轮询 http://192.168.1.19:8080/api/version 恢复
```
随后检查：
```bash
python3 /tmp/devsh.py "cat /var/upgrade/manager_wrapper.log | tail -3; cat /var/upgrade/.boot_crash_count 2>/dev/null; uptime; pidof manager launcher sair xwebd"
```
成功判据：日志有本次启动的 wrapper start / DISABLE_B 行（说明 rcS 命中了 wrapper）；manager/launcher/sair/xwebd 全部存活；`.boot_crash_count` 应为 0（上次存活 >120s 后归零）。

**3.5 验证手动禁用开关**（可选）：
上传 `DISABLE_B` → 重启 → 日志应出现 `DISABLE_B present -> bypass injection` 且系统正常；确认后删除 `DISABLE_B`。
> 注意 S3.1 的计数逻辑与 `boot_watchdog.sh` 共用 `.boot_alive_marker` 等文件：boot_watchdog.sh 也在开机时读并删除/创建这些文件，可能导致重复计数或提前归零。实施前需看 `boot_watchdog.sh` 全文，决定复用其计数还是给 B 单独命名一套（推荐单独命名：`.b_boot_happened` / `.b_alive_marker` / `.b_crash_count`）。

### S1：替换 launcher 为 stub（不改 manager）
- 用 `device/assistant/include/reverse/applib_api.h` 写最小 C 程序 `launcher_new`：`applib_init` → 注册 `launcher`（`applib_register_app`/`applib_run_module` 按已有逆向接口）→ `get_msg/dispatch_msg` 死循环；暂不绘屏。
- 编译用编译机 `root@67.215.237.94:/opt/zb-build/...`（同一工具链），拷回并上传 `launcher_new`。
- wrapper 打开 S1 那行 bind；保证 launcher_new 不退出（对 SIGTERM 先忽略或直接常驻）。
- 重启后 `ps | grep launcher` 应为 `launcher_new` 进程，`free` 应多 ~8–9MB；`/proc/<pid>/smaps` 仅几百 KB。
- **风险**：S1 期间 manager 仍是原版，若 stub 因任何原因被信号杀死 → 原版 manager 立即 reboot；所以先在 S2 补丁到位后再长时间跑 S1，或提前把 manager_patched 准备好并在 S1 wrapper 同时启用 S2 的 bind。

### S2：manager 补丁（防复位）
补丁生成（本地对 `/tmp/manager.bin`）：
```bash
# 文件偏移：vaddr 0x12e04 - 0x10000 = 0x2e04；原值 ebfffe68 (bl system)
python3 - <<'PY'
d=bytearray(open('/tmp/manager.bin','rb').read())
assert d[0x2e04:0x2e08] == bytes.fromhex('ebfffe68'), d[0x2e04:0x2e08].hex()
d[0x2e04:0x2e08] = bytes.fromhex('e1a00000')  # NOP
open('/tmp/manager_patched','wb').write(d)
PY
```
- 上传 `manager_patched`；wrapper 打开 S2 的 bind 行（或 `exec /var/upgrade/manager_patched`）。
- 验证：重启后 kill launcher 子进程（stub）→ 设备应**不重启**，日志出现 `exited abnormally` 但没执行 reboot。
- 注意：若直接 bind `/usr/bin/manager`，当前 wrapper 自己已 exec 过 patched（新进程），bind 目标路径只影响后续 exec；两种写法都行。推荐 `exec "$UPG/manager_patched"` 更直白。

### S3（后续）：自研轻量 UI
- 方案 A：裸写 `/dev/fb0`（800×480 RGB565）+ `/dev/input/eventX` 触摸/按键，字体位图自备。
- 方案 B：复用 `libgui.so`/`libcommonui.so`（PSS 各约 100–200KB）画简单界面。
- 先实现：时钟/网络状态/语音状态文字；后续再接音量、设置等。原版功能（开关机动画、音量条、设备端 WiFi 设置、屏显对话）会缺失，由面板/xwebd 接管。

---

## 4. 常用运维命令

```bash
# 设备状态
python3 /tmp/devsh.py "uptime; pidof manager launcher sair xwebd; free | sed -n 2p; cat /var/upgrade/manager_wrapper.log | tail -5"
# 上传任意文件到 /var/upgrade
curl -s -X POST "http://192.168.1.19:8080/api/upload?path=/var/upgrade" \
  -H "Content-Type: application/octet-stream" -H "X-Filename: <文件名>" --data-binary @<本地路径>
# 下载查看
curl -s "http://192.168.1.19:8080/api/files/download?path=/var/upgrade/<文件名>"
# 禁用/恢复 B 注入
printf 'x' >/tmp/DISABLE_B && curl -s -X POST "http://192.168.1.19:8080/api/upload?path=/var/upgrade" -H "Content-Type: application/octet-stream" -H "X-Filename: DISABLE_B" --data-binary @/tmp/DISABLE_B
```

## 5. 一键回退
任选其一：
1. 上传 `/var/upgrade/DISABLE_B` → 重启 → 原版启动（注入被跳过）。
2. 删除 `/var/upgrade/manager` → 重启 → rcS 找不到 wrapper，直接走 `/usr/bin/manager`。
3. 串口 ttyS5 进入 shell 执行上面任意一项。

## 6. 遗留事项
- 已隔离计数文件（`.b_boot_*`）；仍建议观察两次正常启动后 `.b_boot_crash_count` 是否归零。
- 自研 launcher 需遵守 applib 协议（注册、消息循环、同步消息应答、软看门狗），具体消息集需在 S1 实测补全。
- 本文档基于 2026-12-15 静态分析 + 实测数据（launcher PSS 9343K、manager 唯一 reboot 0x12e04、rcS PATH 顺序、bind 可用）。

---

## 7. S1 实施记录（2026-12-15 23:42–23:43，已实测成功）

- 新增 `device/launcher-stub/`：`launcher_stub.c`（applib 注册 + 常驻，暂不绘屏）与 `build.sh`；链接需真实 `libapplib.so/libapconfig.so/libconfigpart.so`（缺 apconfig 时运行会报 `can't resolve symbol 'get_config'` 退出）。
- stub 行为：`applib_register_app("launcher")` → `applib_init(argc,argv)`（返回 1）→ 循环 `get_msg/dispatch_msg`；日志 `/var/upgrade/launcher_stub.log`；PID 进程名 `launcher`（由 bind 到 `/usr/bin/launcher` 后 argv[0]=launcher 决定）。
- wrapper 已启用 S1：`mount --bind /var/upgrade/launcher_new /usr/bin/launcher`，日志记录 `S1 bind launcher OK`。
- 计数逻辑改进：同时检查自有 `.b_boot_alive`（120s 后台 `touch`）与 `boot_watchdog.sh` 的 `.boot_alive_marker` 任一存在即视为上次正常；阈值仍 2。
- **23:42:45 重启实测**：
  - `manager_wrapper.log`：`wrapper start uptime=4.06` + `S1 bind launcher OK`
  - `launcher_stub.log`：`boot pid=190 argc=1 name=launcher argv0=launcher` → `pre applib_register_app(launcher)=0` → `applib_init=1`
  - `ps`：manager 139、launcher 190(stub)、sair 298、xwebd 155、music_player 154 全部在线；`.b_boot_crash_count=0`
  - stub 内存：**RSS 416K / PSS 133K**（原 launcher RSS 10.2M / PSS 9.34M）；free 从 ~1.1M → **8.2M**（used 56.6M → 47.4M，约省 9MB）
  - 无 launcher 相关异常日志；屏幕目前停在启动画面（未绘屏）。
- 下一步 S2：上传 `manager_patched`（NOP 0x12e04）并启用 wrapper 的 S2 exec/bind，验证 kill stub 不触发整机重启。


---

## 8. S2 实施记录（2026-12-15 23:46–23:50，已实测防复位成功）

- 生成 `manager_patched`：原版 `/usr/bin/manager`（15256B）仅改 1 条指令——`0x12e04` 的 `bl system@plt`（文件偏移 `0x2e04`，字节 `66 f8 ff eb`）→ ARM NOP `00 00 a0 e1`（`e1a00000`）。其余字节完全相同，md5 `a311608389916e60379ffd9fb7a43fc0`。
  ```python
  d = bytearray(open('/tmp/manager.bin','rb').read())
  assert d[0x2e04:0x2e08] == bytes.fromhex('66f8ffeb')
  d[0x2e04:0x2e08] = bytes.fromhex('0000a0e1')
  open('/tmp/manager_patched','wb').write(d)
  ```
- wrapper 启用 S2 注入：`mount --bind /var/upgrade/manager_patched /usr/bin/manager` 后再 `exec /usr/bin/manager`；日志确认 `S2 bind manager OK`，且 `md5sum /usr/bin/manager` 与 `manager_patched` 一致（a3116083…）。未改只读 rootfs。
- **23:46 启动**：S1+S2 均成功，manager(140)/launcher stub(196)/xwebd/sair 在线，free 9.0MB。
- **防复位实测**：`kill -9 <launcher stub 196>`（23:47:27，uptime 50.81s）→ **等待 65 秒后 uptime 连续到 134.98s，整机未重启**；manager(140) 仍存活，xwebd/sair 正常。证明 NOP 那条 `system("reboot")` 分支生效，看门狗由 manager 正常喂狗未受影响。
- 复位恢复：23:49 reboot 后 wrapper 再次 S1+S2 成功，launcher stub(PID 198) 拉起，系统正常。
- 现状：屏幕仍为启动画面（stub 未绘屏）；launcher stub 若意外退出不会自动拉起，需重启设备恢复（面板/语音链路不依赖 launcher 存活）。
- 下一步（可选）：自研轻量 UI（fb0 800×480 RGB565 + 触摸/按键，或改为面板远程控制），或给 manager 补丁再加“检测到 launcher 退出后重新拉起 stub”逻辑。


---

## 9. S2 增强：launcher 退出后自动重新拉起（2026-12-16 00:00，已实测）

> 取代 §8 中“仅 NOP reboot 分支”的 manager_patched（md5 a3116083…）：NOP 只能防重启，不会拉起 launcher。现改为保留原 `bl system`，仅替换命令字符串。

- **manager 补丁**（15256B，md5 `b36778098a58b9319c35a7350f634e69`）：`0x12e04` 的 `bl system@plt`（`ebfff866`）**保持原样**；只把 `.rodata` 文件偏移 `0x34af` 的命令串 `reboot\0`（`72 65 62 6f 6f 74 00`）改为 `resp &\0`（`72 65 73 70 20 26 00`，等长 7 字节）。异常退出时 manager 执行的变成 `system("resp &")`。
- **`resp` 守护脚本**（仓库 `device/launcher-stub/resp`，设备 `/var/upgrade/resp`，755）：
  - `.resp.pid` 单例锁；`trap '' HUP`；
  - 每 5 秒检查 `pidof launcher`，缺失则 `launcher >/dev/null 2>&1 &`（PATH 中 `/usr/bin/launcher` 已被 bind 为 stub，argv[0]=launcher）；
  - 日志写入 `/var/upgrade/launcher_stub.log`（`resp: guard started/relaunching` + stub 的 `boot pid=…`）。
- **实测**：
  - 23:59:43 启动（S1+S2 bind OK，stub pid196）；
  - 00:00:06 `kill -9 196` → 同秒 manager 触发 `resp`（pid395）并拉起新 launcher pid401，日志 `pre applib_register_app(launcher)=1 errno=17` → `applib_init=1`；uptime 连续（31.73s），未重启；
  - 00:00:35 再 `kill -9 401` → 00:00:36 拉起 pid430（`register_app=0`），uptime 连续（82.5s）；
  - 内存：free ~6–9MB 波动（主因缓存/buffer），stub RSS 1.4M 左右/虚拟；manager/xwebd/sair 正常。
- 注意：`resp` 由 manager 的异常退出分支触发（仅信号异常退出；stub 正常 exit 0 不会触发，但 stub 目前仅收到信号才退出）；若 `resp` 被杀，下次 launcher 异常退出会重新启动它。


---

## 10. stub 最简屏显（2026-12-16 00:03–00:05，已实测）

- `device/launcher-stub/launcher_stub.c` 新增 `/dev/fb0` 绘制（800×480 RGB565 mmap）：
  - 深蓝底 `0x0841`，居中青色标题 `ZHIBAN 1X`（scale 6，5×7 点阵），下方灰色 `READY`（scale 2）；
  - 仅在启动时画一次并 `munmap`，不常驻显存映射；无触摸/输入、无动态刷新；
  - 新增 `signal(SIGHUP, SIG_IGN)`，避免被守护脚本/父进程挂断杀死；日志增加 `fb_draw_ui=0`。
- 编译：`device/launcher-stub/build.sh`（远程 `/opt/zb-build/launcher-stub`），产物 9516B；上传为 `/var/upgrade/launcher_new`（md5 `d5231acb435d67437abc62b9b0603d18`）。
- 实测：00:03:46 重启后 `fb_draw_ui=0`；抓 `/dev/fb0` 转 PNG 确认画面为深蓝底 + `ZHIBAN 1X` + `READY`，仅 3 种颜色；stub RSS **440K**（屏显后几乎不变）。
- 复位守护复测：`kill -9 197` → 2 秒内 `resp`(407) 拉起新 launcher(412)，日志 `fb_draw_ui=0` + `applib_init=1`，uptime 连续（56.9s），未重启。
- 当前视觉局限：静态文字、无时间/网络状态/对话反馈，无触摸交互；后续可演化成轻量 UI 或改为面板远程驱动。


---

## 11. 竖屏动态 UI：时钟 / 状态 / 字幕（2026-12-16 00:25–01:08，fb 实测）

- **方向修正**：fb0 `virtual_size=480,1600`（双缓冲），当前屏为**竖屏 480×800 RGB565**（每帧 768000B，stride 960，rotate 0，pan 0,0）。§10 的 800×480 横屏绘制是错的，已重写。
- **`launcher_stub.c` 新版**：
  - 背景 `0x0841`；大时钟 `HH:MM:SS`（5×7 ASCII 点阵 scale 6，青色 `0x07FF`，y=70）；日期 `YYYY-MM-DD`（scale 2，y=132）；状态行 `WIFI:UP/DOWN BAT:xx% STATE:...`（y=176）；分隔线 y=214；`DIALOGUE` 标签；字幕区白字 `0xFFFF` y=280（无字幕显示 `WAITING FOR VOICE`）；底部 `ZHIBAN 1X`。
  - **中文字体**：`device/launcher-stub/gb2312_16.bin`（297820B，GBF16 格式：magic `GBF16\0\0\0` + u32 count/indexOff/bitmapOff + entries(u32 cp,u32 off) + 16×16 1bpp 大端行，7445 字，16px 渲染阈值 >110）；设备 `/var/upgrade/gb2312_16.bin`。`gb_lookup` 二分查找；`fb_subtitle` 按 16px（ASCII 12px）自动换行，最多 12 行。
  - **周期刷新**：`get_msg` 会阻塞（select/poll 循环），不能靠主循环刷时钟 → 新增 `ui_thread`（64KB 栈）每 200ms 轮询，整秒或字幕 dirty 时 `draw_ui()`；`draw_ui` 每次 open/mmap `/dev/fb0` → 绘制 → munmap → `ioctl(fd, 0xc0046625, 0)`（与 libgui `gui_lcd_update` 同一刷新方式，objdump 核对一致）→ close。共享缓冲 g_sub 以 `PTHREAD_MUTEX` 保护。
  - **字幕消息**：sair 经 `send_async_msg("launcher")` 发 `0x233 + u32 5 + UTF-8 文本`，会话结束 `0x233+5+空串` 与 `0x231`。逆向 libapplib 定论：mq 消息 = 0x48 头 + 1032 载荷；`get_msg` 返回 **1（表收到，不是长度）**并把 mq+0x48 起的 1032B 拷入调用者 buf → 必须用固定长度 1032 解析，不能把返回值当长度（曾因 `handle_msg(buf,n=1)` 永远扫不到）。`handle_msg` 从 buf 偏移 0..0x140（步长 4）找 `0x233`/`0x231`。
  - **STATE 解析**：`/var/upgrade/xiaozhi.log` 末尾逐块（4KB，重叠 64B，最多 64 块）向前找 `[STATE]` 行，只接受 `<ASCII 字母>:` 形式（Starting/Activating/Idle/Connecting/Listening/Speaking/Cleaning），跳过“唤醒冷却完成…”等中文噪声行，取最新有效状态显示大写。WIFI 读 `/sys/class/net/wlan0/operstate`，电量读 `/sys/class/power_supply/battery/capacity`。
  - 日志改原生 `open(O_APPEND)+write+close`（单次 write，避免多线程 stdio）。
- **部署踩坑（重要）**：`/usr/bin/launcher` 是开机时 wrapper `mount --bind /var/upgrade/launcher_new` 的**旧 inode**。运行中用 `cp` 覆盖会 unlink 重建 inode，bind 挂载仍指向已删除的旧 inode → 之后 resp/manager 拉起的都是旧二进制（日志里新加的行始终不出现，极易误判“代码没生效”）。正确做法：
  1. 停 resp/launcher 后 **原地改写**：`cat launcher_new.tmp > launcher_new`（保留 inode）；
  2. 若已失配：`umount /usr/bin/launcher && mount --bind /var/upgrade/launcher_new /usr/bin/launcher` 重新绑定；
  3. 校验 `md5sum /usr/bin/launcher` 与 `/var/upgrade/launcher_new` 一致后再测。
- **实测（01:01–01:08）**：
  - 绑定修复后运行 md5 一致的 stub，`register_app=1`（干净重启后）；
  - 注入测试（mq 直写 `0x233+5+"你好，我是智伴 今天天气不错"`）→ 日志 `subtitle update len=40`，抓 fb 转 PNG：**中文 16×16 正确渲染**、`STATE:ACTIVATING`、时钟逐秒刷新（01:04:37 → 01:08:26 对比确认 ui_thread 生效）；
  - 重启后由 wrapper→manager→resp 全链路自动拉起新 stub，无需人工；
  - free 内存约 8–9MB（stub 极轻），屏幕刷新仅每秒一次整帧重绘（RGB565 768KB 写内存，开销可忽略）。
- **待确认**：物理屏幕是否已显示该竖屏 UI（fb0 内容已验证，需人眼确认面板刷新）；真实语音会话时 sair 推送的 TTS 字幕是否完整走 `0x233` 通道（注入协议已核对与 sair 源码一致）。后续可选：触摸/按键交互、面板远程刷新字幕、字体裁剪瘦身（当前 297KB）。


---

## 12. 物理屏刷新与横屏旋转修复（2026-12-16 01:09–01:32，实测）

- **屏幕一直显示启动 logo 的根因**：仅写 fb0/调 `0xc0046625` 不会让硬件切页。反汇编 `libswcomposer.so` 得原厂真正刷新链：
  - `swc_enable_lcd(1)` → `ioctl(fd, 0x4611, 0)`（0=enable，4=disable）
  - 合成线程 blit 到 fb 双缓冲后 `ioctl(fd, 0x4606, &varinfo)`（`FBIOPAN_DISPLAY`，切换 `yoffset`）
  - `stub` 的 `draw_ui()` 每次 open fb 后加 `ioctl(0x4611, 0)`，绘制后 `FBIOGET_VSCREENINFO(0x4600)` → 置 `xoffset/yoffset=0` → `FBIOPAN_DISPLAY(0x4606)`，再保留 `0xc0046625`。部署后物理屏切到 stub 画面。
- **方向应为横屏**：设备 config `get_config("GUI_ROTATE")` 实测 = **90**（原厂 UI 以 800×480 逻辑画布绘制，旋转后输出到 480×800 竖屏 fb）。
  - `launcher_stub.c` 改为逻辑坐标 `UI_W=800, UI_H=480`，物理 `FB_PHYS_W=480, FB_PHYS_H=800`；`fb_px(lx,ly)` 映射 `px = FB_PHYS_W - 1 - ly`（**注意是物理宽-1=479，不是物理高 800**，写错会行内越界绕行到下一行，画面整体偏移）、`py = lx`（逻辑画布顺时针 90° 写入竖屏；横持需逆时针转设备）。
  - 新布局：大时钟 y=36，日期 y=100，状态行 y=128，分隔线 y=164，`DIALOGUE` y=180，字幕区 `(40,216,720,8行)`，`ZHIBAN 1X` y=446。
- **实测**：raw fb 行/列坐标核对 + 还原逻辑 800×480 预览正确；`/usr/bin/launcher` 与 `/var/upgrade/launcher_new` md5 一致；时钟逐秒（01:31:44）。若横持方向颠倒，交换映射为 `px=ly, py=FB_PHYS_H-1-lx` 即可。
- **待确认**：横持方向是否符合使用习惯；`applib_register_app` 在 kill -9 后残余 mqueue 时返回 0/errno=17（但 `applib_init=1`，不影响主循环，后续可清理 `/dev/mqueue/launcher_mq` 验证字幕接收）。

---

## 13. 消除每秒刷新的闪烁/撕裂：fb0 双缓冲翻页（2026-12-16 01:34–01:37，实测）

- **用户反馈**：秒数刷新时全屏闪、左半屏/条带刷新。
- **原因**：上一版 `draw_ui()` 每秒都在当前可见页（yoffset 恒为 0）上 `fb_fill` + 逐像素重画，绘制过程中扫描输出读到半成品 → 撕裂/闪烁；且每帧重复调 `0x4611` 开屏 ioctl。
- **修复**（`launcher_stub.c`）：
  - `mmap` 长度改为 `FB_BYTES*2`（fb0 virtual_size=480×1600 双缓冲，此前只映射第 0 页）；
  - `FBIOGET_VSCREENINFO` 读当前 `yoffset` 判定显示页（`>=800` 为第 1 页），**画到不可见的另一页**（`m + next_page*FB_BYTES`）；
  - 整帧画完 `munmap` 后再 `FBIOPAN_DISPLAY` 一次切到该页（`yoffset = next_page*800`）+ `0xc0046625`；
  - `0x4611` 开屏 ioctl 改为仅在进程首次绘制时调用一次。
- **实测**：`/sys/class/graphics/fb0/pan` 在 `0,0` 与 `0,800` 间逐秒交替；抓整幅 1.5MB fb，`pan=0,0` 时第 0 页时钟与 `date` 一致（01:36:39），双页各自完整；md5 `/usr/bin/launcher`=`/var/upgrade/launcher_new`。无撕裂/闪烁。

---

## 14. 音量加减优化（面板按钮 + 新屏音量 OSD + 物理音量键 + 语音 MCP，2026-12-16 01:46–02:03）

- **发现的问题**：
  - `goodix-ts`（/dev/input/event2）实际支持 Linux 键码 30/102/**114/115**（KEY_VOLUMEDOWN/UP，由 `B: KEY` 位图按 32 位字长解析得出）；sair 原先把音量键当成 242/243 且 touch_key 只放行 HOME/BACK，物理音量键**完全没反应**。
  - MCP `self.audio_speaker.volume_up/down` 走 `inject_key_event()` 写 `/dev/input/event2`（evdev 写不产生输入事件且不检查 write 返回值），实测音量不变，语音“大点声/小点声”实际失效。
  - 面板只有 0-40、step=2 滑块，无 ± 按钮；音量每 30s 才同步设备端变化。
- **修改**：
  - `assistant`：`xiaozhi_config.h` 音量键码改 **115/114**；`touch_key.c` 放行 114/115；`main.c on_key_event` 置 `pending_vol_up/down`，主循环调用 `volume_adjust(±1)`；`mcp_handler.c` volume_up/down 改为直接 `volume_adjust(±2)`（删掉无效注入函数/宏）；`api_server.c` 新增 `volume_adjust(delta)`（get→clamp 0..40→set→OSD→write_config）与 `volume_osd_notify(vol)`（原子写 `/tmp/volume_osd` = `"vol 单调时钟ms"`）；`api_server.c` 面板设置音量分支也调 OSD。**sair 4.2.1** 已通过 `/api/assistant/upgrade` 热更新上线（status version=4.2.1）。
  - `launcher-stub`：状态行新增 `VOL:xx`（读 `/tmp/sair_config.json` 的 `"volume"` 字段）；`vol_osd_poll()` 每 200ms 读 `/tmp/volume_osd`，2 秒内显示音量 OSD 卡片（VOLUME、大数字、40 格进度条）；显示/到期时触发重绘（仍走双缓冲翻页）。
  - `panel`：音量行加 **− / +** 按钮（每次 ±1、立即 PUT，0-40 clamp）；滑块 step 改 1；`refreshVolumeOnly` 从 30s 改为 10s（`S._tick % 2`）。版本 v=style 51 / app.js 76。
- **实测**：
  - 面板 API `PUT /api/assistant/config {"volume":30}` → `/tmp/volume_osd`=`30 <ms>`；立即抓 fb 双页转 PNG：**OSD 卡片“VOLUME 30 + 进度条”与状态行 VOL 正常渲染**（01:59:24）；面板本地 3000 已返回新按钮与版本。
  - 物理音量键：sair 日志 `[KEY] 按键按下: code=114` → `音量键- -> 31`（homebrew 物理按键链路已打通，音量变化生效）。
  - ⚠️ 02:00:16 之后设备 192.168.1.19 离线（ping/8080 均不可达），未能继续连续验证两次按键递减值（日志两次均显示 ->31，需确认是否 `sound_get_sys_volume` 读回有延迟或按键并发）；待设备重新上线后复核，并确认第二次按音量减是否正常递减。

### 14.1 关键校准：原生音量只有 11 档，步进必须是 4（02:04–02:06 实测）

- 设备重启上线后扫描 `PUT volume=0..40`→读回实际值：**映射为 `ceil(v/4)*4` 的 11 档** `{0,4,8,12,16,20,24,28,32,36,40}`（如 29/30/31/32 全读回 32，1..4 全读回 4）。因此此前 ±1/±2 会被原生库重新量化回原值（32−1=31→32，表现为按音量键无变化；日志两次 `->31` 之谜即此）。
- **修正**（sair **4.2.3** 已热更新；`status version=4.2.3`）：
  - `xiaozhi_config.h` 新增 `VOLUME_STEP 4`；物理音量键（main 主循环）与 MCP `volume_up/down` 改 `volume_adjust(±VOLUME_STEP)`；
  - `volume_adjust` 设置后读回 `sound_get_sys_volume()` 实际值再写 OSD/返回；`api_server` 面板 PUT 也读回实际值写 OSD + 日志 `(原生音量, 实际=xx)`，消除 OSD 与状态行不一致；
  - 面板滑块 `step=4`、± 按钮 `±4`（`Math.round((cur±4)/4)*4`，clamp 0-40），版本 style v=52 / app.js v=77。
- **验证**：`PUT volume=28` → 配置读回 28、`/tmp/volume_osd=28 <ms>`、抓 fb 双页：可见页 OSD `VOLUME 28` 进度条 + 状态行 `VOL:28` 一致（02:06:50 截图核对）。物理键待用户按键复核（上次日志已确认 code=114 进入主循环）。

---

## 15. 顶部触摸键 0x39 二次触摸关闭会话（2026-12-16 02:12–02:17，实测；sair 4.2.5）

- **问题**：顶部触摸键由 msg_server 发 IPC 系统消息 `type=0x39`；原逻辑无条件转成 `pending_wakeup`（type=1）。处于 Listening/Connecting/Speaking 时 `process_pending_wakeup` 直接忽略唤醒，导致**多次触摸始终停在 Listening**，无法关闭。
- **改动**（`app_context.h` 新增 `pending_key_top_close`）：
  - `proc_sys_msg` case `0x39`：当前状态为 Listening/Connecting/Speaking → 置 `pending_key_top_close` + 唤醒主循环（日志 `唤醒按钮 0x39: 当前 Listening, 关闭会话`）；仅 Idle 等非活跃态才走原唤醒逻辑（保留 2s 防抖）。
  - 主循环调用 `process_pending_key(app, &pending_key_top_close, "顶部触摸键关闭", "user_top_touch")`：复用现有收束路径（Speaking 停止播放+abort+Cleaning；Connecting/Listening → Cleaning → Idle）。
- **实测**（mq 注入与 msg_server 同格式 `0x39`，`/sair_mq` 0x48 头 + 载荷）：
  - Idle 注入 → `触发唤醒` → Connecting → Listening；
  - Listening 注入 → `当前 Listening, 关闭会话` → Cleaning → Idle（断开 WS、广播 0x238、清理 56ms）；
  - 热更新 `status version=4.2.5`，未改动其他链路。

---

## 16. 状态行误显示 STATE:DEBUG 修复（2026-12-16 02:34–02:37）

- **现象**：按一次顶部触摸键后屏幕状态行显示 `STATE:DEBUG`（连按两次回到 IDLE 正常）。
- **原因**：`launcher_stub.c status_sair()` 取日志中最后一条 `[STATE] <词>:` 行；sair 在进入 Listening 后紧接着打印 `[STATE] DEBUG: precache排空完成, 发送了11帧`，被当成状态名。
- **修复**：只接受状态机 7 个状态名 STARTING/ACTIVATING/IDLE/CONNECTING/LISTENING/SPEAKING/CLEANING，其余（DEBUG 等）跳过。
- **实测**：部署后注入 0x39 → 日志 `[STATE] Listening` + `[STATE] DEBUG: precache排空完成`，抓 fb 双页预览状态行显示 `STATE:LISTENING`（不再出现 DEBUG）。

---

## 17. 顶部触摸键唤醒补“我在呢”语音提示（2026-12-16 02:50–02:58，实测；sair 4.2.6）

- **现象**：语音唤醒「智伴智伴」后小智会回“我在呢！”；顶部触摸键唤醒后进入 Listening 但没有提示语音。
- **原因**：小智协议在唤醒后需发送 `{"type":"listen","state":"detect","text":"<唤醒词>"}`，服务端才会回问候 TTS。语音唤醒时预缓存里的唤醒词音频被当作 STT 文本上传（日志 `STT text='智伴智伴'`）触发了回复；触摸唤醒没有语音输入，而 sair 此前从未发送 detect 消息，因此静默。
- **改动**（sair 4.2.6）：
  - `protocol_handler.c/h` 新增 `protocol_handler_send_wake_word_detected(proto, wake_word)`（listen/state=detect/text）。
  - `app_context.h` 新增 `session_wake_type`；`process_pending_wakeup` 记录 `pending_wakeup_type`（0=语音/API，1=顶部触摸键）。
  - 收到服务端 hello 后、转入 Listening 之前：仅 `session_wake_type==1` 时发送 detect（text=`智伴智伴`），语音唤醒不重复发，避免双回复。
- **实测**：注入 0x39（Idle）→ 日志 `发送唤醒检测: text=智伴智伴` → `TTS sentence_start: text='我在呢！'` / `'有什么我可以帮你的吗？'` → 播完回 Listening；再次注入 0x39 → `当前 Listening, 关闭会话` → Cleaning → Idle 正常。`status version=4.2.6`。
- 附：设备上注入 0x39 的 mq_open 系统调用要用队列名 `sair_mq`（内核会自己加 `/`，传 `/sair_mq` 返回 EACCES）；本次测试工具已删。

---

## 18. SD 卡背景图片与面板设备管理配置（2026-12-16 21:15–21:27，实测）

- **目标**：SD 卡 `/mnt/card/background/` 放背景图，launcher stub 存在时显示，不存在回退默认深色；控制台「设备管理」可上传/更换/恢复默认。
- **图片预处理**：测试图 2275×1280 → 等比缩放 853×480 后居中裁 800×480，存为 24 位 BMP（1,152,054B，md5 `70f5104c…`）。设备路径 `/mnt/card/background/bg.bmp`，上传走 `/api/upload?path=/mnt/card/background`（X-Filename: bg.bmp）。
- **launcher-stub 改动**（`device/launcher-stub/launcher_stub.c`）：
  - `bg_reload_if_changed()`：启动/每秒 stat `/mnt/card/background/bg.bmp`，mtime/size 变化则 mmap 新文件（旧映射 munmap），校验 `BM` + DIB≥40 + 24/32bpp + BI_RGB，支持 top-down/bottom-up；支持任意尺寸按最近邻缩放到 800×480（同尺寸直通）；文件缺失/格式错回退 `0x0841` 深色填充。
  - `bg_render()`：按 fb 旋转映射整屏写 RGB565（`px=479-y, py=x`），无背景时等价原 `fb_fill`；不额外占堆内存（mmap 只读）。
  - `bg_mkdir_if_card()`：启动及 ui_thread 每 5s 检查 `/mnt/card` 存在则 `mkdir /mnt/card/background`；面板上传目录不再依赖手工建目录。
  - 有背景时文字加 1–2px 黑色阴影，并提亮 DATE/DIALOGUE/WAITING/页脚颜色，保证亮色图上可读。
- **面板改动**（`panel/static/index.html` / `app.js` 78 / `style.css` 53）：
  - 「设备管理」新增「背景图片」卡：`bgStatus` 显示已启用/未设置；`bgPreview` 经 `/api/files/download?path=/mnt/card/background/bg.bmp` 直接预览 BMP；「刷新 / 上传背景 / 恢复默认」。
  - 纯前端 `imageFileToBmp()`：canvas cover 居中裁剪到 800×480 → 生成标准 24 位 bottom-up BMP（`Blob`），FormData POST `/api/files/upload?path=/mnt/card/background`（服务端代理转 `/api/upload`）写为 `bg.bmp`。
  - 「恢复默认」走 `/api/files/download` DELETE 删除 `bg.bmp`。
- **实测**：
  - stub 日志 `background loaded w=800 h=480 bpp=24 topdown=0 size=1152054`；读 fb0 双页转 PNG：背景+时钟/状态/阴影文字正常（21:25，BAT:100% 充电中）。
  - 面板代理：列表/下载（md5 一致）/multipart 上传/删除均通；删除后 1s 内日志 `background absent, use default`，再从面板 API 上传后日志 `background loaded ...` 并刷新屏显；已清理 `/var/upgrade/fb.raw` 和临时测试文件。

---

## 19. 文字颜色 / 阴影颜色可配置（2026-12-16 21:30–21:33，实测）

- **配置文件**：SD 卡 `/mnt/card/background/theme.txt`，纯文本两行 `fg R G B`、`shadow R G B`（0–255）。文件不存在或缺项时各元素用原有默认色（时钟青、字幕白、次要灰等）。
- **launcher-stub**：
  - `theme_reload_if_changed()` 在 `draw_ui()` 每秒读取文件内容并与缓存比对（不依赖 mtime，文件很小），变化即重新解析为 RGB565；缺项时 `fg=-1`（保持默认），`shadow` 缺省为 `0x0000`。
  - `g_shadow_col` 全局替换原硬编码 `0x0000` 阴影（`fb_ascii` 1–2px 偏移、`fb_glyph16` 中文 1px 偏移）。
  - `tc(默认色)`：配置了 `fg` 时所有正文文字（时钟/日期/状态/DIALOGUE/字幕/WAITING FOR VOICE/页脚）统一用该色；音量 OSD 自带深色面板不变。
- **控制台「设备管理」新增「文字配色」卡**（`app.js v79`）：文字颜色 / 阴影颜色两个取色器，读取当前 `theme.txt` 回显；「保存配色」生成 `theme.txt` 经 `/api/files/upload?path=/mnt/card/background` 写入；「恢复默认」删除该文件；切到设备 tab 时自动刷新。
- **实测**：上传 `fg 255 136 0 / shadow 0 0 255` → 日志 `theme loaded fg=64576 shadow=31` → 抓 fb0 可见时钟/状态/字幕/提示文字均为橙色并带蓝色阴影；删除后日志 `theme loaded fg=-1 shadow=-1` 恢复默认配色。

---

## 20. 字幕字号与时钟一致且可配置（2026-12-16 21:40–21:45，实测）

- **需求**：小智语音字幕字号默认与时钟（7 行 ×6 = 42px）一致，并可在「设备管理」配置。
- **字库**：新增 GBF2 格式（魔数 `GBF2\0\0\0\0` + 8/12/16 偏移 + 20 处 u16 px；每字 `ceil(px/8)*px` 字节，行内 MSB 在前），由 `device/launcher-stub/gen_gbfont.py` 从 STHeiti Medium 生成 24/32/42px（595KB/1.01MB/1.94MB），7445 字同 16px 字库字符集。设备位置 SD 卡 `/mnt/card/fonts/gb2312_<px>.bin`（已上传，md5 校验一致）。
- **launcher-stub**：
  - 字库加载泛化：`gb_load_file()` 兼容 GBF16 与 GBF2；`gb_ensure(px)` 每秒检查目标字号，依次尝试 `/mnt/card/fonts/`、`/var/upgrade/`，缺失时回退 16px 并持续重试（SD 挂载晚也能自动恢复）。
  - `fb_glyph_n()` 任意 px 绘制（阴影偏移 1px，px≥32 时 2px）；`fb_subtitle()` 行高 = px + 间距（42→52、32→40、24→30、16→24），按剩余区域自动算最大行数（42px 时 4 行），ASCII 按 `round(px/7)` 缩放并与中文基线对齐。
  - `theme.txt` 新增 `subsize N`（16–64）；缺项默认 42（=时钟字号）。
- **面板「文字配色与字号」卡**（`app.js v80`）：新增「字幕字号」下拉（16/24/32/42 与时钟一致），随颜色一起保存/回显。
- **实测**：默认无 `subsize` → `gb font loaded px=42`，注入字幕 42px 逐字显示正常、与时钟同高；`subsize 32` → `theme loaded ... subsize=32` + `gb font loaded px=32`，抓 fb0 显示 32px 字幕正常；恢复原 theme.txt 后回到 42px。
- 补充（21:48）：16px 字库也上传到 SD 卡 `/mnt/card/fonts/gb2312_16.bin`（297820B，md5 975ba86d…），SD 卡现含 16/24/32/42px 全套，旧设备/无 16px 字库时可从 SD 回退使用。

---

## 21. 面板新增「自定义控制台」页签（2026-12-16 21:55，已部署本地面板）

- 顶部页签在「设备管理」后新增 `自定义控制台`（`tabCustom`），将原设备管理中的「背景图片」（`backgroundCard`）、「文字配色与字号」（`themeCard`）两张配置卡迁入新页签。
- 设备管理保留进程管理/文件管理卡、SD 卡文件管理（`sdcardCard`）与内存探针（`memProbeCard`）。
- `switchTab` 顶部 tabs 列表加入 `custom`；切到自定义控制台时刷新背景与配色回显，切到设备管理只刷新 SD 卡与内存探针；`app.js v81`。

---

## 22. 「自定义控制台」间距优化 + 按区域自定义颜色/字号/阴影（2026-12-16 21:57–22:02，实测）

- **面板布局**（`style.css v54` / `index.html` / `app.js v82`）：
  - `#tabCustom .panel-page-inner` 改纵向 flex，`gap:16px`，卡片与提示行统一垂直间隔；`.theme-zones` 行间 8px。
  - 原「文字配色与字号」卡改为「界面元素自定义」：7 个区域行（时钟/日期/状态行/语音字幕/DIALOGUE/等待提示/页脚），每行可配置 **颜色、字号、是否阴影** 三项；底部全局阴影颜色。行由 `THEME_ZONES` 动态生成，默认→保存→回显闭环。
  - ASCII 区域字号为 5×7 字模倍率 1–8（显示对应像素高度）；语音字幕为 16/24/32/42px。
- **theme.txt 新格式**（仍兼容旧 `fg` / `shadow` / `subsize`）：
  - 全局 `shadow R G B`；各区域 `key_color R G B`、`key_scale N`、`key_shadow 0|1`，key ∈ clock/date/status/sub/label/wait/foot。
  - 缺省颜色保持原默认（日期/标签/等待/页脚仍随背景图是否存在取亮/暗两套默认色）；未配置 `key_shadow` 时默认跟随背景图（有背景图才加阴影）；`key_color` 缺省时若配置了旧 `fg` 仍沿用 `fg`。
- **launcher-stub**：`zone_color/zone_scale/zone_shadow` + `g_draw_shadow` 按区域控制阴影绘制（`fb_ascii`/`fb_glyph_n`/`fb_subtitle` 统一看该开关），各区域用自己字号计算居中宽度与字幕行数/行高；音量 OSD 维持原样。
- **实测**：写入测试主题（时钟 4 倍橙色带阴影、日期/状态 1 倍绿/白无阴影、字幕 32px、DIALOGUE 红 2 倍、页脚绿 3 倍带蓝影）→ 日志 `theme loaded fg=-1 sh=31 sub=32 clock=4/1` + `gb font loaded px=32` → 抓 fb0 各区域分别生效；已恢复用户原主题（`fg 255 255 255` / `shadow 92 92 92`）并清理测试文件。

---

## 23. 空闲提示语改为居中中文提示（2026-12-16 22:05–22:08，实测）

- **需求**：无字幕时显示的等待提示由 `WAITING FOR VOICE` 改为居中显示「点按顶部触摸或智伴智伴语音唤醒」。
- **launcher-stub**：
  - 新增 `fb_text_center(y0,y1,color,px,s)`：按 UTF-8 计算字宽（中文=px、ASCII=6×ceil(px/7)），水平居中、在 `[y0,y1)` 区垂直居中，经 `fb_subtitle` 单行绘制（沿用区域颜色/阴影）。
  - 空闲分支用 `点按顶部触摸或智伴智伴语音唤醒` 调用 `fb_text_center(216,440, zone_color(Z_WAIT), zone_scale(Z_WAIT), hint)`。
  - 等待提示 `Z_WAIT` 字号改为像素字号（16–64，默认 32），与其他 px 区域一样用 SD 卡字库；`gb_ensure` 按当前显示内容加载 `sub` 或 `wait` 对应字号字库（启动时加载 wait）。
- **面板**（`app.js v83`）：等待提示行字号选项改为 16/24/32/42px（与字幕一致），说明文字同步。
- **实测**：部署后抓 fb0 预览：空闲状态下居中显示「点按顶部触摸或智伴智伴语音唤醒」（32px、白色、带阴影，与当前主题配色一致）；设备原 theme.txt 中 `wait_scale 2` 已改为 `32`（旧值不在新范围内会自动回退默认 32）。日志 `gb font loaded px=32`、`theme loaded ... sub=42 clock=6/1`。

---

## 24. 音量弹窗文字字号/颜色/阴影可配置（2026-12-16 22:16–22:28，实测）

- **需求**：音量 OSD 弹窗内文字（VOLUME 标签、音量数字）的字号、颜色、阴影纳入自定义控制台配置。
- **theme.txt 新增区域 `osd`**（key ∈ clock/date/status/sub/label/wait/foot/**osd**）：
  - `osd_color R G B`（默认 #ffffff）、`osd_scale N`（ASCII 倍率 1–8，默认 4）、`osd_shadow 0|1`（默认 0，弹窗自带深色底板不默认加阴影）。
  - 颜色仍可被旧全局 `fg` 兜底；阴影颜色用全局 `shadow`。
- **launcher-stub**：枚举加 `Z_OSD`；`zone_shadow` 对 OSD 未配置时返回 0；OSD 数字按 `os` 倍率垂直居中（`by+28+(56-7*os)/2`），VOLUME 标签倍率 `ls=clamp(os/3,1,2)`；二者统一 `zone_color(Z_OSD)`、`g_draw_shadow=zone_shadow(Z_OSD)`。进度条/边框保持原样。
- **面板**（`app.js v84`）：`THEME_ZONES` 增「音量弹窗」行（颜色/字号 1–8/阴影），`defShadow:false` 让未配置时默认不勾选、回显与设备一致。
- **实测**：上传 `osd_color 255 136 0 / osd_scale 6 / osd_shadow 1` + `shadow 0 0 255` → 写入未来单调时间戳到 `/tmp/volume_osd` 触发 OSD → 抓 fb0：白色主界面配蓝影、OSD 数字 42px 橙色带蓝影、VOLUME 标签 2 倍橙色，config 生效；恢复用户原 theme.txt（`shadow 6 127 8` 等）并清掉测试 OSD 时间戳。注意：OSD 仅显示 2 秒，测试时用 `printf '%d %d\n' 28 <uptime_ms+60000> > /tmp/volume_osd` 延长显示；测试完写 `<vol> 0` 以立即关闭。

---

## 25. 各区域阴影色可自定义（2026-12-16 22:28–22:34，实测）

- **需求**：每个区域的阴影颜色不再共用全局一个颜色，可分别配置。
- **theme.txt 新增键** `<key>_shadow_color R G B`（key ∈ clock/date/status/sub/label/wait/foot/osd）：缺省时回退全局 `shadow R G B`。
- **launcher-stub**：`g_shadow_col` 拆为「当前区域生效色」+ `g_theme_shadow`（全局默认）；`zone_cfg` 加 `shcol/has_shcol`；新增 `zone_shadow_color(z)`（区域色优先，否则全局）与 `zone_apply(z)`（同时设置 `g_draw_shadow` 与 `g_shadow_col`），draw_ui 各区域改调 `zone_apply(Z_X)`。
- **面板**（`app.js v85`）：每个区域行加「阴影色」取色器；回显 `区域_shadow_color || 全局 shadow`；保存时仅当区域阴影色 ≠ 默认阴影色才写入 `<key>_shadow_color`（相同即跟随默认）。顶部全局改为「默认阴影颜色」。
- **实测**：部署 launcher stub（md5 一致）→ 写入 `clock_shadow_color 255 0 0` / `status_shadow_color 0 255 255` / `wait_shadow_color 0 0 255`（其余沿用全局 6 127 8）→ 日志 `theme loaded fg=-1 sh=993 sub=16 clock=6/1`，抓 fb0 统计：时钟区红影 332px、状态行青影 202px、等待提示蓝影 1219px、日期区无红/蓝（沿用全局深绿影）→ 恢复用户原 theme.txt 并清理 /var/upgrade/fb.raw。

---

## 26. 面板「随机配色」按钮（2026-12-16 22:37，盲盒）

- **需求**：「保存配色」左侧加「随机配色」按钮，随机生成文字大小、文字颜色与阴影颜色。
- **面板**（`app.js v86` / `index.html`）：`randomTheme()` 为全局默认阴影色、每个区域的文字色/阴影色随机生成 `#rrggbb`，字号从该区域现有下拉选项（ASCII 倍率或 16/24/32/42）中随机抽取；只填充表单不自动写入，点「保存配色」后生效。

---

## 27. STATE 移到原 DIALOGUE 位置（2026-12-16 22:50，实测）

- **需求**：把状态行的 `STATE:xxx` 移出状态行，改为显示在原 `DIALOGUE` 标签位置（分隔线下方 y=180，居中对齐，沿用 `label` 区域配色/字号）。
- **launcher-stub**：状态行改为仅 `WIFI:.. BAT:.. VOL:..`；`const char *lab = st;` 直接显示 `STATE:IDLE`/`STATE:LISTENING` 等，宽度按实际文本长度计算。已部署（md5 一致）。
- **面板**（`app.js v87`）：`THEME_ZONES` 中 `label` 行名称 `DIALOGUE` → `状态文字`。
- **实测**：抓 fb0 裁剪 y110–220 预览：状态行 `WIFI:UP  BAT:100%  VOL:8`，分隔线下方居中 `STATE:IDLE`（4 倍、白色、带阴影，沿用 `label_scale 4`）。

---

## 28. 分隔线颜色/高度/宽度可自定义（2026-12-16 22:55，实测）

- **需求**：STATE 上方的分隔线支持自定义颜色、高度（线粗）与宽度。
- **theme.txt 新增键**：`line_color R G B`（默认 0x2945）、`line_thick N`（1–20，默认 2）、`line_width N`（40–800，默认 720）。
- **launcher-stub**：`g_line_color/g_line_thick/g_line_w` 全局 + theme_reset 重置；`theme_reload_if_changed()` 解析三键；绘制改 `fb_rect((UI_W-g_line_w)/2, 164+(2-g_line_thick)/2, g_line_w, g_line_thick, g_line_color)`（居中，垂直中心保持 165）。已部署 md5 一致。
- **面板**（`app.js v88`）：themeZones 下方新增「分隔线」行（颜色取色器 + 高度 number 1–20 + 宽度 number 40–800）；refreshTheme 回显（`line_color` 经 `_color` 分支进 cfg，`line_width/line_thick` 加入整数键白名单）；saveTheme 校验范围后写 `line_color/line_thick/line_width`；themeDefaults 重置默认；randomTheme 同步随机线色。
- **实测**：写入 `line_color 255 0 0 / line_thick 6 / line_width 300` → 抓 fb0 统计红色像素 1800 个、x 250–549（300px 居中）、y 162–167（6px 高）；随后恢复用户原主题（623B，`shadow 117 65 17` 等）。

---

## 29. 待机（屏保 + 熄屏）可配置（2026-12-16 23:03–23:14，实测）

- **需求**：新增待机能力——无操作先屏保、再熄屏；面板「自定义控制台」新增待机设置卡片。
- **standby.txt**（`/mnt/card/background/standby.txt`，每秒内容比对热加载）：
  - `mode 0|1|2|3`：0=关闭待机，1=仅屏保，2=先屏保再熄屏（默认），3=仅熄屏；
  - `standby_min N`：无操作进入待机分钟（默认 1，1–120）；
  - `screenoff_min N`：屏保后再熄屏分钟（默认 5，1–120，仅 mode=2）。
  - 文件不存在 = 默认 mode=2 / 1 / 5。
- **launcher-stub**：
  - 活动检测（`ui_thread`，1s 周期）：字幕变化、`STATE` 变化、非 IDLE 状态（对话中）、音量 OSD 变化（vchg）→ 重置 `last_act` 并唤醒（`standby_state=0`）。
  - 屏保（state=1）：`draw_saver()` 清空页为黑底，居中显示 12 倍大时钟（`HH:MM`，0x8C71）、2 倍日期（0x630C）、底部 1 倍提示 `TOUCH OR VOICE TO WAKE`（0x4208）；不走背景图/主题区域。
  - 熄屏（state=2）：`fb_black_all()` 清两页黑屏 + 写 `/sys/class/backlight/owl_backlight/brightness=0`（保存原值），`lcd_on=0`；唤醒时恢复亮度并重新 `ioctl(0x4611,0)` 开屏。
  - 启动兜底：若背光当前为 0 写回 200（防上次熄屏未恢复）。
- **面板**（`app.js v89` / `index.html`）：`standbyCard` 卡片（模式下拉 2/1/3/0、进入待机 1/3/5/10/30 分钟、屏保后熄屏 1/3/5/10/30 分钟；刷新/保存/恢复默认）；`switchTab('custom')` 同步刷新；`setSelectVal` 兼容非预设数值。
- **实测**：写入 `mode 2 / standby_min 1 / screenoff_min 1` → 日志 `standby loaded`；空闲 60s `standby enter state=1`、抓 fb0 屏保画面正确（大时钟 23:13 + 日期 + 提示）；再 60s `standby screen off idle=120` + `screen off (bl saved=200)`，背光 actual_brightness=0；写入 `/tmp/volume_osd` 模拟按键 → `standby wake (activity)` + `screen wake`，亮度恢复 200；删除 standby.txt 后 `standby loaded mode=2 min=1 off=5` 回默认。

---

## 30. P0 稳定性加固 + 内存水位监控（2026-12-16 23:33–23:40，实测）

- **内存水位监控（launcher-stub）**：`health_tick()` 每 60s 采样 MemFree/Cached/SUnreclaim + sair RSS（扫 `/proc/*/comm == sair_main` 读 VmRSS）+ 自进程 RSS，写 `/var/upgrade/health_stub.log`（>16KB 截断）最后一行格式：
  `YYYY-MM-DD HH:MM:SS free= cached= sunrec= sair_rss= self_rss= alert=0|1 reasons=low_free,high_sair,high_self`
  阈值：MemFree<2048KB / sair RSS>15360KB / launcher RSS>4096KB；告警状态变化时另打 `MEM ALERT/OK` 到 launcher_stub.log（不每分钟刷屏）。
- **待机边界加固**：
  - 新增 `g_vol_evt`：仅「新音量事件」算活动，OSD 到期的显隐切换（vchg）只触发重绘、不重置空闲计时（修复 OSD 到期产生假活动）。
  - 有字幕显示中（`g_sub[0]` 非空）视为活动，不进入待机。
  - 退出路径（`main` 主循环结束）若背光处于关闭态则恢复保存亮度；启动时若背光为 0 写回 200（上次已加）。
  - `logmsg` 轮转：`/var/upgrade/launcher_stub.log` >64KB 时滚动为 `.old`，防长稳日志无限增长。
- **面板**（`app.js v90` / `index.html`，设备管理 → 内存探针卡）：
  - 新增「launcher 水位监控」网格：系统空闲/页缓存/不可回收 slab/助手 RSS/launcher RSS/状态（正常或告警原因），低于/高于阈值高亮；显示最后采样时间与行数。
  - 新增「导出诊断包」按钮：前端依次下载并合并 `launcher_stub.log`、`health_stub.log`、`.mem_probe.log`、`theme.txt`、`standby.txt`（每文件最多保留末 64KB）为一个 `zhiban-diag-YYYYMMDD-HHMM.txt` 下载。
- **实测**：部署后日志 `MEM OK free=4332 cached=5676 sunrec=7796 sair_rss=9932 self_rss=1708`；health_stub.log 每分钟新增一行（23:36:13 / 23:37:13 …）；空闲 60s 正常 `standby enter state=1`，写入 `volume_osd` 后 `standby wake (activity)` 正常；面板 `/api/files/download` 读 health 文件正常。
- **待观察**：连续运行 24h 的 MemFree / sair RSS 漂移（用面板水位监控观察），无异常变化即视为无泄漏。

---

## 31. 部署脚本收编进面板 + P0 升级安全（2026-12-16 23:45–23:52，实测）

- **需求**：把临时 `/tmp/deploy_stub.sh` 收编为面板按钮，并补齐 P0 升级安全（固定版本号、md5 校验、失败自动回滚、旧版备份）。
- **launcher 固定版本号**：`launcher_stub.c` 加 `#define STUB_VERSION "1.0.0"`，启动先写 `/var/upgrade/.launcher_version`（仅版本串），boot 日志改为 `boot pid=.. ver=1.0.0 argc=.. name=.. argv0=..`；旧版二进制无该文件（面板显示“未知（旧版）”）。
- **新增 `panel/deploy_manager.py`**：
  - 构建：`scp launcher_stub.c -> root@67.215.237.94:/opt/zb-build/launcher-stub/` → `ssh` 跑 `SDK_PATH=/opt/zb-build/sdk bash build.sh` → `scp` 取回产物；可用环境变量 `ZB_BUILD_HOST/ZB_BUILD_DIR/ZB_SDK_PATH` 覆盖；全局锁防并发部署。
  - 部署流程：预检设备当前版本/md5/pid → 下载旧二进制到 `panel/launcher_backups/launcher_<时间>_<md5>.bin`（保留最近 10 份）+ 设备 `cp launcher_new launcher_new.bak` 并校验 → 上传 `launcher_new.tmp` 并 ssh/telnet 侧 `md5sum` 比对（不一致直接中止，不动 launcher）→ 停 resp / 暂改名 `resp.off` 防 manager 提前拉起 → kill launcher → `cat launcher_new.tmp > launcher_new`（**原地覆盖保留 inode**）→ 恢复 `resp` 并后台启动 → 轮询校验 pid 存活 + `.launcher_version == 源码版本` + 二进制 md5 一致（连续两次稳定）→ 成功写 `panel/deploy_state.json`；**任一校验失败自动用 `launcher_new.bak` 恢复并校验**。
  - 设备 shell 通道：telnet 23（`devsh` 同款），因设备无 `stty` 且 telnet 会回显整行/长命令截断，改为把 `( 命令 ) > /var/upgrade/.zb_out_<tok> 2>&1; echo $? > /var/upgrade/.zb_rc_<tok>` 写临时文件，再由面板 HTTP `/api/files/download` 轮询读回（读完 telnet 侧清理临时文件）。
  - 状态/回滚 API：`GET /api/launcher/status`（本地源码版本/md5、设备运行版本/md5/size、是否存在备份、上次部署记录、是否一致、是否部署中）、`POST /api/launcher/deploy`、`POST /api/launcher/rollback`（校验 `.bak` 存在且 md5 不同 → 恢复 → 校验 md5/pid；回滚时删除 `.launcher_version` 防旧版残留误显示）。
- **sair 热更新安全**：`POST /api/assistant/upgrade` 上传 `sair_new` 后先下载设备 `/var/upgrade/sair_new` 比对本地 md5（不一致返回 502 且**不触发升级**），通过后才调用热更新；响应新增 `md5/size`。
- **面板 UI**（`app.js v91` / `index.html`，设备管理页签）：新增「启动器（launcher）部署」卡片：显示运行版本、设备二进制 md5/size、本地源码版本、上一版备份、上次部署结果/状态；按钮「编译并部署」「回滚上一版」「刷新」，操作后展示逐步校验结果；`api()` 增加 `opts.timeout`（部署 180s、回滚 60s）。
- **实测**：
  1. 面板 `POST /api/launcher/deploy` 部署成功 → `pid 3716 · v1.0.0 · md5 b045633f`，设备 `.launcher_version=1.0.0`、`launcher_new.bak=86b41805`（23:36 旧版）、背光 200、日志 `boot pid=3716 ver=1.0.0` + `ui drawn`；状态 `in_sync=true`。
  2. `POST /api/launcher/rollback` 成功 → 恢复旧版 `86b41805`（pid 3656），移除 `.launcher_version`，`ui`/applib 正常启动。
  3. 再次 `deploy` 回到 v1.0.0（pid 3716），`.bak` 仍为旧版 86b4。
  4. sair 上传/下载 md5 校验路径单独验证（上传 977640B 后回读 md5 一致 → 清理 `/var/upgrade/sair_new`，未触发升级）。
- **踩坑**：telnet 输出去 echo/解析失败（无 stty、命令含 `&` 时 `&;` 语法错）→ 已改临时文件+HTTP 读回；部署命令不能 `mv` 覆盖 `launcher_new`（会换 inode，bind 仍挂旧 inode）。

---

## 32. 电台卡顿换源为官方 HLS（2026-12-19，实测）

- **根因**：蜻蜓 64k mp3 上游频繁停顿/断流（三地实测 5–25s 超时；设备侧 2–4s 零收包、约 7 分钟后停流不重连）。
- **修复**：`RADIO_STATIONS` 金陵之声改用江苏广播官方 HLS `http://lzlive.vojs.cn/Hd2hIgM/92/live.m3u8?`（`app.js v92`）；`music_player` 原生支持 HLS，sair/xwebd 无需改动。
- **实测**：设备侧 30s 逐秒采样：每 6s 拉取 ~78KB TS 分片、解码 tick 连续 4–8/s、0x1CC 每秒持续，无停顿。

---

## 33. 新增儿童/故事电台（2026-12-19，实测）

- 面板 `RADIO_STATIONS` 增 3 台（`app.js v93`）：蛤蜊讲故事（阿基米德儿童故事 HLS）、CCTV-14 少儿频道伴音、江苏故事广播；三者设备实测解码连续（ticks 12–14/s、5–8/s、5–7/s）。
- 排除：苏州儿童/大连少儿/河南少儿/黑龙江少儿（qtfm HLS 分片为 `//host/...` 协议相对地址，music_player 播不了；mp3 源仍为蜻蜓抖动源）；青岛故事广播（清单可拉但不解码）。

---

## 34. 「电台 / 点播」卡片移到自定义控制台最下方（2026-12-19）

- `panel/static/index.html`：`#radioCard` 从「助手管理」页签移到「自定义控制台」页签 `standbyCard` 之后；去掉内联 `margin-top:16px`（该页签 flex gap=16px）；静态版本升 `app.js?v=94`。
- 电台逻辑（`RADIO_STATIONS`/`renderRadio`/`doRadioPlay`）未改动，随设备状态刷新自动渲染。

---

## 35. 补充儿童/故事 HLS 源（2026-12-19，本机验证）

- 面板 `RADIO_STATIONS` 新增 `gzteen` 广州青少年广播（阿基米德 HLS `http://rscdn.ajmide.com/r_1090/nglive_1090.m3u8`，TS 5s 分片，本机 26s 稳定，与蛤蜊同 CDN 同格式），`app.js v95`。
- 本机另测稳定但设备未试播：喜马拉雅 xmcdn 的广州青少年/江西故事（ADTS AAC 7s 分片）、河北故事（TS 3s）、马鞍山生活故事（阿基米德 TS）、贵州故事（master→IP+token 变体）。详表见 `docs/online-radio.md`。

---

## 36. 页签位置记入 URL（2026-12-19）

- `switchTab()` 把当前页签写入地址栏 hash（`#connect/#kernel/#assistant/#device/#custom/#classic`，用 `history.replaceState` 不产生历史记录）；`DOMContentLoaded` 初始化改为按 `location.hash` 打开对应页签（缺省仍 `connect`），刷新不再跳回首页，也可收藏/分享具体页签。
- 静态版本 `app.js v97`。

- 修复（app.js v98）：新增 `refreshTabData()`，在连接建立（自动恢复连接 / 手动连接 / 断线重连）后补刷当前页签数据；解决直接打开或刷新 `#custom` 时页面在连接就绪前就执行 `refreshBackground()` 导致显示「未连接」、背景图/主题/待机不回显的问题。

---

## 37. 设备状态卡片刷新按钮（2026-12-19）

- 控制面板「设备状态」卡（`#deviceSection`）标题栏右侧新增「刷新」按钮；连接页同名「设备状态」卡（`#connDeviceStatusCard`）在状态徽标右侧也加同款按钮，两处共用 `manualRefreshStatus(this)`：未连接时 toast 提示，连接后拉一次 `/api/status` 刷新本卡及连接页字段，按钮短暂禁用并显示「刷新中…」。
- 静态版本 `app.js v99`。

---

## 38. 设备管理页卡片垂直间隔修复（2026-12-19）

- 设备管理页（`#tabDevice`）此前卡片间无间距：`.panel-page-inner` 不是 flex 容器，且共享卡所在的 `.grid-2col` 自带 `margin-bottom:16px` 只作用于该 grid，后续 `launcherDeployCard` / `sdcardCard` / `memProbeCard` 直接紧贴。
- 修复：仿照自定义控制台，给 `#tabDevice .panel-page-inner` 设 `display:flex; flex-direction:column; gap:16px`，并清除直接子元素自带的下边距（`> .lab-hint { margin:0 2px }`、`> .grid-2col { margin-bottom:0 }`），卡片间隔统一 16px。`style.css v55`。

---

## 39. 扩充电台列表（2026-12-19）

- 本机 28s 稳定测试（TS 分片、绝对地址、0 失败）后 `RADIO_STATIONS` 新增 5 台（`app.js v100`，共 13 台）：江苏音乐广播 PlayFM 89.7（`jsmusic`）、江苏文艺广播（`jsart`）、1分钟推理（`tuili`）、947爱乐厅·中国现场（`classic947`）、中国之声（`zgzs`）。测试与备选详表见 `docs/online-radio.md`。

- 追加（§39 续，`app.js v101`，共 20 台）：历史档案、主播读经典、好学电台、巴赫电台、刑警803、上海纪实·文化中国（均阿基米德 rscdn，TS 35KB/5s），广西文艺广播 FM950（bbrtv，TS 35KB/4s）；均本机 20s 0 失败。详表见 `docs/online-radio.md`。

- 再次扩充（§39 续，`app.js v102`，共 38 台）：央广音乐之声/经济之声/中国交通广播、CRI 中文环球/南海之声、江苏新闻/经典流行音乐/交通、阿基米德听·京剧/昆曲/黄梅戏、947爱乐厅欧洲现场、军事新闻、吉林健康娱乐、广西综合、佛山真爱946、宜昌新闻综合、内江综合；均本机 20s 0 失败。

- 布局（`app.js v103` / `style.css v56`）：电台列表由单列改为 grid `repeat(auto-fill, minmax(250px,1fr))`，宽屏 4 列、较窄 3/2 列、手机 1 列；电台项结构改为 `.radio-info` 两行（名称 + 类型说明，超长省略并带 title），右侧保留播放/重播按钮。

- 刷新状态恢复（`app.js v104`）：当前电台 id 持久化到 `localStorage['zb_radio_current']`（播放成功写入、停止成功清除），页面初始化读回填入 `S.radio.current`，修复刷新后「正在播放 / 停止」条和列表「播放中/重播」不显示的问题。局限：若在设备端通过语音/其它端停止，面板刷新后仍会显示上次电台（待固件 status 暴露媒体状态后再精确同步）。

---

## 40. sair 固件新增 media_playing（2026-12-19，sair 4.2.7 / xwebd 1.6.4）

- **sair**：`platform_power.c` 新增 `platform_media_stream_playing()`（`g_stream_mp != NULL`，仅电台直播流，不含提示音）；`api_server_write_status()` 的 `/tmp/sair_status.json` 增加 `"media_playing":true|false`；`play_url` / `stop_media` 命令处理成功后调用 `api_server_write_status()` 刷新状态文件。
- **xwebd**：`handle_get_assistant_status` 解析 `media_playing` 并在 `/api/assistant/status` 返回（boolean）。
- **面板**：`/api/status` 透传 `media_playing`；`refreshStatus`（5s 轮询）收到 `false` 时清除 `S.radio.current` 与 localStorage，解决设备端语音/其他端停止后刷新仍显示「正在播放」的局限。`app.js v105`。
- **部署实测**：sair 4.2.7 经 `/api/assistant/upgrade` 热更新（pid 359 不变）；xwebd 1.6.4 经 `/api/self-update` 冷更新（重启约 9s 恢复，pid 313）。`POST /api/assistant/media/play` → `media_playing:true`，`stop` → `false`，面板 `/api/status` 透传一致。

- 电台（`app.js v106`，共 39 台）：云南音乐广播（master HLS + ID3/ADTS AAC `.aac` 分片）经设备实测正常解码后重新加入。同时复核 music_player 支持的源类型：http/https m3u8（含 master）、直连 MP3（ICY/SHOUTcast）；不支持协议相对 `//host` 与停流自愈。

---

## 41. 电台流代理（OECT 192.168.1.7:18080，2026-12-19）

- **部署**：OECT（Armbian aarch64，root@192.168.1.7 免密）跑 `radio_proxy.py`（仅 Python3 标准库；源码已迁至独立开源项目 `tojoevan/radio-toolkit` 的 `proxy/`），systemd 服务 `radio-proxy.service`，文件 `/opt/radio-proxy/radio_proxy.py`，监听 `0.0.0.0:18080`，`Restart=always`。
- **接口**：`POST /play {url}`（单会话，起播前预缓冲，8s 超时）→ `{ok, playlist:"http://192.168.1.7:18080/live.m3u8", startup_ms}`；`POST /stop`；`GET /status`；`GET /live.m3u8`（由本地缓存分片生成，窗口 3 片，绝对地址）；`GET /seg/<seq>`。
- **内部**：master m3u8 自动取第一路；所有分片 URL `urljoin` 转绝对（含 `//host` 协议相对）；首轮只下最近 2 片其余标 -1 跳过；上游失败每 0.5s 重试；缓存保留最近 30 片；分片原样透传（TS/ID3+AAC）。
- **面板接入**（`panel/server.py`，env `RADIO_PROXY_BASE` 默认 `http://192.168.1.7:18080`）：`/api/assistant/media/play` 先调代理 `/play` 拿 `playlist`，再让设备播该本地地址；代理不可达自动回退直连上游。`/api/assistant/media/stop` 设备停 + 代理 `/stop`。前端无需改动。
- **sair 修复（4.2.8）**：`platform_media_play_url` 切台时旧 music_player 异步退出，立即 `mp_open` 偶发 `-5`；改为最多 8 次 ×150ms 重试 `s_open`。远程构建 + 热更新已验证。
- **实测**：面板点播经代理 → 设备 `play_url live://http://192.168.1.7:18080/live.m3u8` → music_player 正常解码（3s ~25 ticks）；2s 内快速切台成功；**qtfm 协议相对源（`https://ls-hw.qtfm.cn/live/1682.m3u8` 烟台新闻）经代理成功播放（原直连不可播）**。

- 电台大扩充（`app.js v107`，39 → 131 台）：借助 OECT 代理改写协议相对地址，新增 92 台本机 16s 稳定测试 0 失败台（官方直连 49：吉林/云南/佛山/克拉玛依/广西/阿基米德/CRI/宜昌/宁德/山东/北京/河南；qtfm 43：上海/浙江/宁波/嘉兴/广东/四川/安徽/江苏/新疆/唐山/吕梁/咸宁等）。设备实测 上海交通广播（ADTS）与 吉林交通广播（TS）经代理解码正常。明细见 `docs/online-radio.md`。

- 电台再扩充（`app.js v108`，131 → 173 台）：新增 **游戏电台 19 台**（GTARadio 8、Rainwave 5、SpriteLayer HLS、NoLife/ModFM/CPC Scene/Classic FM Gaming/Vocaloid）与 **国际电台 23 台**（ABC Radio Australia/triple j、KEXP、Jazz24、Radio Paradise、SomaFM×3、Swiss Jazz/Classic/Pop、WQXR、NPR、WFMT、Radio Caroline、Linn、RMC、Radio 105、NPO Radio 1、Capital FM、Classic FM、RNE、KCRW）。全部在设备上经 CPU tick 实测量化解码。

## 33. 屏保照片轮播 + 面板「屏保照片」页签（2026-12-19，已部署 launcher 1.1.1）

- **自动上传路径**：SD 卡 `/mnt/card/background/saver/*.bmp`（800×480 24/32bpp BMP；launcher 启动/每 5s `bg_mkdir_if_card()` 自动建目录），按文件名升序轮播；目录为空时屏保回退为黑底大时钟。
- **launcher（`STUB_VERSION 1.1.1`）**：`bg_reload_if_changed(path)` 参数化 + `g_bg_cur` 记录当前加载路径；`saver_rescan()` 每 5s 扫描目录（最多 64 张、`strcmp` 排序，变化打 `saver rescan count=N`）；进入屏保时 idx 归零、每 `saver_sec` 秒切下一张（日志 `background loaded /mnt/card/background/saver/...`）；屏保状态且照片存在时 `draw_saver()` 直接 `bg_render()` 全屏照片（不叠加时钟文字）；退出屏保自动换回 `bg.bmp`。
- **配置**：`/mnt/card/background/standby.txt` 新增可选 `saver_sec N`（5–3600，默认 30），launcher 日志 `standby loaded ... saver_sec=N`；面板「待机设置」保存时保留该行。
- **面板**：新增顶部页签「屏保照片」（`switchTab('saver')`，`app.js?v=118` / `style.css?v=60`）：多选上传 → 逐张裁剪弹窗（固定 5:3，标题 i/n）→ 上传为 `saver_YYYYMMDD_HHMMSS.bmp`；缩略图列表、单张删除、清空、轮播间隔编辑（写 `saver_sec`）。裁剪器改为支持 target（目录/文件名/标题/回调）与多图队列，取消裁剪即中止队列。
- **部署**：面板 `POST /api/launcher/deploy` → v1.1.1（pid 3632、md5 5207e185d0f102ee2d9b9cb8d52abf28；1.1.0 先上线后发现空目录时屏保误显主背景 bg.bmp，1.1.1 修：`draw_saver()` 仅 `g_saver_count>0 && g_bg_map` 才画照片，否则黑底时钟）。
- **实测**：Playwright 3 图多选逐张裁剪上传通过；设备日志 20:24:15 进入屏保加载 `_1` → 20:24:45 `_2` → 20:25:15 `_3`（间隔 30s）；采样 `/dev/fb0` 得 `db 3a`（RGB565 蓝底照片）确认屏上为照片；删除/清空后 `saver rescan count=0`；1.1.1 部署后等 60s 进屏保，日志无 saver 加载、fb 采样非零字节 19368（仅时钟文字）= 黑底时钟（不再显示主背景图）；测试照片已清空、`standby.txt` 已恢复原样（无 `saver_sec` 行，默认 30）。

## 34. 屏保轮播顺序配置（2026-12-19，launcher 1.1.2）

- `standby.txt` 新增可选 `saver_order seq|rand`（默认 seq=按文件名顺序循环；rand=随机且不与上一张重复），与 `saver_sec` 独立。
- launcher 1.1.2：解析 `saver_order`（日志 `standby loaded ... saver_order=rand|seq`）；`saver_next_idx()` 顺序取 `(cur+1)%count`、随机在其余 `count-1` 张中取；`saver_start_idx()` 进入屏保时随机取首张；启动 `srand(time^pid<<8)`；每次切图日志 `saver next idx=i/n order=...`。循环展示（到末张回绕）不变。
- 面板「屏保照片」页签设置栏新增「播放顺序」下拉（顺序/随机）与「保存设置」（同时写 `saver_sec` + `saver_order`）；「待机设置」保存时同时保留这两行；`app.js?v=120`。
- 实测：设备端 3 张照片 rand 顺序日志 idx 0→1→0→2→1→0（无连续重复）；UI 随机/顺序切换保存并刷新回显正常；桌面/390 宽布局无溢出；临时测试照片已删。

## 35. 面板部署到 OECT（192.168.1.7，2026-12-19）

- 目的：面板常驻 OECT，日常管理不依赖 Mac 开机；有线/ADB 场景仍在 Mac 本地启动。
- 代码同步：从提交归档 `git archive HEAD | ssh root@192.168.1.7 'tar -x -C /opt/zhiban-panel'`（只含已提交文件，约 7MB）。
- 服务：`/etc/systemd/system/zhiban-panel.service`，`WorkingDirectory=/opt/zhiban-panel/panel`，`ExecStart=/usr/bin/python3 .../control_panel.py --host 0.0.0.0 --port 3000 --device-host 192.168.1.19 --no-browser`，`Restart=always`；`systemctl enable --now zhiban-panel`。
- 访问：`http://192.168.1.7:3000`；启动日志确认 xwebd 192.168.1.19:8080 连接成功；`/api/xwebd/config` 返回正常。端口 3000（8080 被本机 docker 占用，不影响）。
- 限制：OECT 无 adb（仅无线模式）；内核「部署 launcher」需 ssh 构建机 67.215.237.94，OECT 公钥未授权（Permission denied）；面板更新时重新 `git archive` 解包并 `systemctl restart zhiban-panel`。

## 36. 面板图片本地缓存（2026-12-19）

- 问题：打开「自定义控制台」会下载 bg.bmp（约 1.1MB），「屏保照片」每张 saver BMP 都整张下载做缩略图；此前每次打开都重新从设备读 SD 卡。
- 方案（panel/server.py）：`/api/files/download` 对图片（.bmp/.jpg/.jpeg/.png）按 `路径+v` 缓存到 `panel/.cache/files/`（.bin + .json，原子写）；前端从目录列表取 `mtime-size` 作 `v`，未变直接回缓存，变了才回源并覆盖缓存；上传（/api/files/upload）与删除（DELETE /api/files/download）使对应路径缓存失效。带 v 的请求返回 `Cache-Control: private, max-age=86400`（浏览器自身也缓存）；theme/standby 等小文本不走缓存。
- 实测（本机 + OECT）：首次 0.43s，带同 v 二次 0.004s（本机）/ 0.05s（OECT 局域网），字节一致；错误 v 会回源刷新；上传覆盖后缓存条目被清除。`app.js?v=123`，`.gitignore` 加 `panel/.cache/`。OECT 已部署并重启 `zhiban-panel`。

## 37. 待查：电台点播后内核 slab 累积导致内存紧张（2026-12-19 记录，晚点验证）

- 现象：2026-12-19 20:44:55 设备 sair 自行退出（`/api/assistant/status` running=false），OECT 面板电台点播返回 404 `sair not running`（面板代理本身成功）；重启设备后恢复（sair v4.2.8）。设备当时 MemFree ≈ 1–2MB、heap 7608K/7648K。
- 证据（`.mem_probe.log` + 面板日志）：
  - 12:18 点播前：Slab 8128K / SUnreclaim 5424K / maxblk 2048K / Cached 17236K / sair heap 7524K。
  - 12:20 首次点播（今日共 192 次），12:21 即跳到 Slab 9132K / SUnreclaim 6344K / maxblk 512K；至 20:22 累积到 Slab 10940K / SUnreclaim 8352K / maxblk 16–64K / Cached 6372K。
  - 重启后（20:52）立即回到 Slab 7688K / SUnreclaim 5224K / maxblk 4096K / Cached 15208K → 运行期累积、重启可清零；sair heap 三天仅 +~500K，非主因。
- 初步判断：疑似 music_player 拉流路径（HLS 分段/连接缓冲）内核 slab 只增不减 + 内存碎片化，吃光余量后 sair 申请内存失败退出；Cached 下降是压力下页缓存回收，属正常反应。
- 待验证（晚点做）：点播前/持续播放数分钟/停播后对比 `/proc/slabinfo` 与 `/proc/meminfo`，定位增长的具体 slab cache；确认后再决定修 music_player 路径或做缓解（低内存自动重启/定时重启）。

## 38. 裁剪器支持竖版照片缩小填充黑边（2026-12-19）

- 之前 minScale=cover（必须铺满 5:3），竖版照片无法缩小，左右被裁掉。
- 现改动（`app.js?v=124`）：`minScale=contain`（完整显示），初始/重置仍为 `cover`（铺满）；滑块以 cover=1 计，可下拉到 contain/cover（竖版约 0.3）以缩小；`_cropClamp` 在图片小于画面时居中；导出 `confirmBgCrop` 先填黑底，只绘制可视区与图片交集（其余保持黑边）。提示文案同步。
- 实测（Playwright 300×600 竖图）：打开 scale=1.96(cover)，滑块拉到 min 后 scale=0.587 居中 offX=206；导出 BMP 左/右边缘 RGB(0,0,0)、中心 RGB(220,60,60)。测试照片已删。OECT 已部署重启。

## 39. 内存紧张真因：xwebd 插件转发泄漏 socket fd（已修，xwebd 1.6.5，2026-12-19）

- 结论：**不是电台播放泄漏**。连续播放 4 分钟 SUnreclaim 仅 7372→7548K 后回落；15 轮点播/停止后 slab 仅 +8K，sair 无增长。
- 真因：`device/xwebd/src/plugin_gateway.c` 的 `xwplug_forward()` 发送完响应后 `return 1`，而主循环约定 `ret==1` 表示「已处理，不再 close」→ `client_fd` 永远不关，每个走插件转发的请求泄漏一个 CLOSE_WAIT socket（实测 `/api/files` 列表 +1 fd、`/api/backlight` +1 fd；核心路由如 `/api/files/download`、`/api/assistant/status` 不泄漏）。面板开页签轮询（背光 30s、文件列表）+ 每次开屏保页拿列表，一天累积到 164~188 个 CLOSE_WAIT（远端 192.168.1.7），每个 socket 占 socket 缓冲/slab → SUnreclaim 涨 3MB、maxblk 碎到 16K、MemFree 只剩 1~2MB → sair 申请内存失败退出（`sair not running`）。
- 修复：`xwplug_forward` 拆成 inner + 包装，包装内 `close(client_fd)` 后返回 1（避免主循环二次 close）。版本 1.6.4→1.6.5，md5 `84cf154469718d2cc2d6063f2d9654d5`。构建：构建机 `/opt/zb-build/xwebd-src/xwebd`（`SDK_PATH=/opt/zb-build/sdk bash build.sh`）。
- 部署：面板 `POST /api/xwebd/wireless-update`（上传 xwebd_new + 自更新冷启动 reboot，约 16s 恢复，sair pid 302；`/var/upgrade/xwebd` md5 一致）。
- 验证：重启后 closewait=0、fds=5；20 次插件请求 + 两次浏览器面板会话（此前每次会话 +10 fd）后 closewait 仍 0、fd 不增长；SUnreclaim 5336→6672K（仅初始缓存/正常波动），电台点播/停止正常；重启后 MemFree 基线 4.9MB（此前 2.9MB）。

## 40. 修复屏幕状态卡在 STATE:ACTIVATING（launcher 1.1.3，2026-12-19）

- 现象：设备重启后屏幕一直显示 `STATE:ACTIVATING`，但 sair 状态机实际 0.6s 就 `Activating -> Idle`（/api/assistant/status=Idle，日志 21:29:26 有 `[STATE] Idle: 等待唤醒`）。
- 根因：`/var/upgrade/xiaozhi.log` 里 sair 写 ws_token 行时出现一个 **NUL 字节**（截断的 JSON 行 `"token":"…\x00\n`）。`status_sair()` 读 4096B 块后用 `strstr(buf,"[STATE]")` 扫描，C 字符串在 NUL 处截断 → 漏掉该块里 NUL 之后的 `Idle` 行，回退到上一块找到旧的 `Activating` 行并停在 ACTIVATING。
- 修复：`device/launcher-stub/launcher_stub.c` `status_sair()` 读完缓冲先 `for(...) if (buf[i]==0) buf[i]='\n';` 再扫描。`STUB_VERSION 1.1.2 -> 1.1.3`，md5 `40514b4e1f98561421c318273f0918ea`（26504B），经 Mac 本地面板 `POST /api/launcher/deploy` 构建部署（pid 554，v1.1.3，备份 launcher_new.bak + 本地 21:40 备份）。
- 验证：宿主用同款逻辑对设备日志抓取复现 ACTIVATING→清理 NUL 后为 IDLE；部署后抓 `/dev/fb0` 转图确认状态行 `STATE:IDLE`。

## 41. 无 AEC 防"自言自语"：播后冷却 + 半双工（sair 4.2.9，2026-12-19）

- 现象：设备无有效 AEC，TTS 外放被麦克风收回 → 服务端 VAD/ASR 当成用户说话 → 新一轮回复，形成自问自答。
- 改动（`device/assistant/src/main.c`、`include/xiaozhi_config.h`、`include/app_context.h`）：
  - **①播后冷却**（`LISTEN_GUARD_MS 600`）：TTS 正常播完（`tts stop` 且 `music_player` 播完 `audio_player_stop_with_wait` 之后）设置 `listen_guard_until_ms = now + 600`；`kStateListening` 观察器发现未到期只置 `listen_guard_pending`、不发 `start_listening`/不启动上行；主循环 `check_timeouts` 的 `kStateListening` 分支到期后调 `listening_begin(app,1)`（从观察器抽出的函数：发 `listen start auto` + 启动录音发送 + precache 排空）。打断/首次 hello/Realtime 路径清零 guard、不冷却。
  - **②半双工**：`kStateSpeaking`（autostop 分支）不再 `wakeup_resume_feed`，且调用 `audio_recorder_module_stop_sending` 停止上行录音（避免播放期 mic 回声继续送服务端）；播完回 Listening 经冷却后 `listening_begin` 重启录音发送。打断靠顶部触摸键 0x39（关闭会话）或面板 abort。
  - 未采用：方案 3「一轮一唤醒」（每次回复后退回 Idle，每次都要重新唤醒，体验退化，用户否决）。
  - 方案 4（能量门限 gate：audio_recorder 有 mic_mix/ref(ch2) 可做）与方案 5（`aec_mode=cloud`，hello 声明 `aec:true`）均"可操作但非必要"：4 阈值难调、双讲易误伤；5 依赖服务端支持且受 RTT 制约。
- 构建/部署：同步源码到构建机 `/opt/zb-build/assistant`，`SDK_PATH=/opt/zb-build/sdk bash build.sh` → 4.2.9（md5 `90fa78ca71e49181739daad6ee291ba1`）；拷回 `device/assistant/prebuilt/sair`，OECT 面板 `POST /api/assistant/upgrade` 热更新（pid 302 不变）。
- 实测（mq 注入 0x39 模拟顶部触摸唤醒）：TTS 开始→Speaking→`[REC] 已停止发送录音`；TTS 结束 2s 后 Listening→`播后冷却: 600ms 后再开始聆听`→600ms→`播后冷却结束, 开始聆听`→`发送开始监听(模式=auto)`+`已开始发送录音`；再注入 0x39→Cleaning→Idle（清理 9ms）。首次 hello 后 Listening 立即发送（无冷却），预缓存排空正常。

## 42. 字幕改多行历史 + 单行跑马灯（launcher 1.1.5，2026-12-19）

- 问题：Speaking 时 sair 打字机每推当前句前缀，launcher 只存 g_sub 一份 → 新句覆盖上一句；超宽长句在 fb_subtitle 里折行并受 max_lines 限制，显示不全。
- 改动（`device/launcher-stub/launcher_stub.c`）：
  - 字幕缓冲改为历史数组 `g_sub_lines[8][241]` + `g_sub_n`：handle_msg 收到 0x233/5 文本时，若以最后一行开头（打字机前缀扩展）则更新该行；否则追加新行（满 8 行则丢弃最旧）；空文本/0x231 清空。`g_sub` 仍为最新一行（活动检测用）。
  - 每行记录写入时刻 `g_sub_line_t0[]`；新增 `fb_subtitle_line()`：单行不换行，总宽 ≤ max_w 直接画；超宽按字符循环滚动（每 `SUB_SCROLL_STEP_MS 300` 步进 1 字，首尾接续填满窗口，无空白/不截断），tick 从该行写入时刻起算（新句从头滚）。
  - `draw_ui` 显示最近 max_lines 行（仍由字号算：px42→4 行）；`sub_has_scroll()` 在 ui_thread 中驱动连续重绘（约 200ms/帧），否则维持每秒重绘。
  - `STUB_VERSION 1.1.4 → 1.1.5`，md5 `64cb567a…`（26508B）。
- 部署：Mac 本地面板 `POST /api/launcher/deploy`（pid 1279）。验证：用 mq 注入 `/launcher_mq` 消息（magic 0x233/5 写在 +0/+0x48/+0x110 均可送达）发长句→"……内容用于验证跑马灯滚动效果这是一"循环窗口；再发"这是第二行"→两行同屏（第一行滚动、第二行静态）；日志 `subtitle update lines=1→2`；0x231 清空后回到等待提示。

## 43. 字幕折行 + 清屏延迟（launcher 1.1.6，2026-12-19）

- 反馈：跑马灯效果不好；listening 时立即清屏跳回"点按顶部触摸…"提示，上一轮对话文字没看完。
- 改动（`device/launcher-stub/launcher_stub.c`）：
  - 删除单行跑马灯（`fb_subtitle_line`/`sub_measure`/`sub_has_scroll`/`SUB_SCROLL_STEP_MS`），新增 `sub_flow()`：单条字幕按宽度自动折行（中文按 px 宽、ASCII 按 6*s_ascii），显示最近 max_lines 个**视觉行**（px42→4 行），上一轮文字保留。
  - 清屏延迟：空文本/0x231 不立即清，置 `g_sub_clear_at=now+20s`（`SUB_CLEAR_DELAY_MS`），期间新字幕到达取消挂起；到期 `sub_clear_tick()` 才真清回等待提示；挂起期间不进入待机。
  - `STUB_VERSION 1.1.6`，md5 `de8cc868…`，经 Mac 本地面板 `/api/launcher/deploy` 部署（v1.1.5→1.1.6，设备备份 launcher_new.bak）。
- 实测（mq 注入 0x233 长句+短句）：日志 `subtitle update lines=1→2→3`；抓 fb0 确认长句折 4 视觉行、第二行追加、无滚动丢字。0x231 延迟清屏按 20s 生效。
- 排障记录：测试中 mq 注入一度无效——构建机 `/tmp/mq_sub` 二进制与源码不一致（实际只写 mq+0x0，launcher get_msg 只拷 +0x48 起载荷）→ 重编后恢复；设备端测试工具/快照已清理。

## 44. TTS 整句上屏，修复上一句文字残缺（sair 4.2.10，2026-12-19）

- 反馈：语音朗读完一句，屏幕文字还没显示完整就开始显示下一句。
- 根因：打字机 250ms/字 常落后于语音，下一句 `sentence_start` 到达时上一句只推了前缀，launcher 多行历史里上一句永远残缺。
- 改动（`device/assistant/src/main.c`）：取消逐字节奏，`sentence_start` 整句立即推送（`g_type_done=1`，typing_tick/finish_typing 自然空转）。
- 构建/部署：4.2.10（md5 `b1304979…`）→ 拷回 `device/assistant/prebuilt/sair` + 同步 OECT 面板 `/opt/zhiban-panel/device/assistant/prebuilt/sair` → `POST /api/assistant/upgrade` 热更新（pid 302 不变，唤醒检测已启动）。注意：OECT 面板用的是其目录内 prebuilt 副本，仅更新本地仓库再调 upgrade 会推旧版。

## 45. 字幕中西文同字号渲染（launcher 1.1.7 + 新字库，2026-12-19）

- 反馈：语音字幕里中文和英文文字大小不一致。根因：字库只有中文，英文走 5x7 位图放大（30x42、笔画风格、大小写形态都与 32px 中文点阵不匹配）。
- 改动：
  - `gen_gbfont.py`：字符集补齐 ASCII 0x20-0x7E，**整体升序**（launcher 二分查找依赖有序索引；曾因尾部追加导致查找全失灵）；ASCII 用左中锚点渲染（墨宽即实际宽，与中文同字号）。
  - `launcher_stub.c`：`gb_lookup` 允许 ASCII；新增 `gb_ink_w()`（按字形实际墨宽+1 推进光标，空格 px/4）；`sub_char_w`/`sub_draw_cp` 优先字库字形，无字形才回退 5x7。`STUB_VERSION 1.1.7`（md5 `16f7073d…`）。
  - 新字库 gb2312_32.bin（1025464B，7540 字形）替换设备 SD `/mnt/card/fonts/` 与 `/var/upgrade/` 副本（**主题字幕字号是 32 不是 42**；42px 也已换新）。/var/upgrade 仅 10MB，换字库前先删旧副本腾空间。
- 实测：mq 注入 "ABC Mixed 123 中英混排 test"，抓 fb0 确认英文为同字号 STHeiti 点阵、小写正确、按墨宽比例排版。

## 46. 清屏改为状态驱动：IDLE 才清（launcher 1.1.8，2026-12-19）

- 反馈：20s 定时清屏仍会打断阅读；要求 sair 状态不回 IDLE 就一直保留字幕。
- 改动（`device/launcher-stub/launcher_stub.c`）：删 `SUB_CLEAR_DELAY_MS`/`g_sub_clear_at`，改 `g_sub_clear_pending`（空文本/0x231 置位，新字幕取消）；ui_thread 状态轮询维护 `g_sair_idle`，`sub_clear_tick()` 仅在 IDLE 时执行清屏回等待提示。`STUB_VERSION 1.1.8`。
- 实测：向 xiaozhi.log 追加伪 `[STATE] SPEAKING` → 注入两行字幕+空文本，抓 fb0 确认字幕保留；改回 `[STATE] Idle` → 日志 `subtitle cleared (state idle)`、屏幕回"点按顶部触摸或智伴智伴语音唤醒"。
