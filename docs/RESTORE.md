# 重置后快速恢复（不用重新逆向、不用重新生成补丁）

设备恢复出厂 / 重置后，把语音唤醒修回来。**目标耗时 2 分钟，零重新生成。**

补丁、授权凭据、开机脚本都已在 `firmware/` 留档，密文包 `firmware/vault.tar.enc` 随仓库走，
所以本地目录被删也不会丢（口令在密码管理器里）。

---

## 一条命令

```bash
cd projects/xiaozhi-zhiban-1x

./scripts/restore_after_reset.sh --check     # 先体检：查留档 md5 + 面板可达 + 设备现状
./scripts/restore_after_reset.sh             # 真的恢复：上传补丁引擎 → 重启
```

面板不在默认地址时：

```bash
PANEL=http://192.168.1.19:8080 ./scripts/restore_after_reset.sh
```

脚本做的事，只有一件是必需的：**把补丁版 `libsair_asr.so` 传到 `/var/upgrade/`，然后重启。**
其余都是体检和提示。

### 为什么这样就够了

```
开机（test.sh 在 sair 启动前执行）
  ├─ cp /usr/local/resource/duilite/saveprofile.txt → /tmp/saveprofile.txt   授权凭据进 tmpfs
  ├─ export LD_LIBRARY_PATH=/var/upgrade:$LD_LIBRARY_PATH                   补丁 so 优先加载
  └─ busybox telnetd -p 23 -l /bin/sh                                       留个后门方便排查
重启后 sair 启动 → asr_engine_init 成功 → wakeup_init=0 → 语音唤醒可用
```

`/tmp` 是 tmpfs，重启必丢，所以 profile **不靠手工塞**，靠开机脚本每次自动灌。

---

## 三种现场，对症下药

| 现场 | 判据 | 处理 |
|---|---|---|
| **A. 只丢了补丁引擎**（最常见） | 面板能连，`/var/upgrade/` 里没有 `libsair_asr.so` | 跑一键脚本，完事 |
| **B. test.sh 被重置成最小版** | 激活后仍不唤醒；开机脚本里没有 `saveprofile` / `LD_LIBRARY_PATH` 两行 | telnet 进设备，用 `firmware/test.sh` 内容 heredoc 重写 + `chmod 755`（脚本会打印现成命令） |
| **C. `/var/upgrade` 整块被擦** | 面板也连不上（`xwebd` 跟着没了） | 📕 **脚本无能为力**，走 USB / 原厂升级通道重刷，再从头部署一次 |

### B 的成因（写下来省得下次踩）

两处机制会把 `test.sh` 覆盖掉：

1. `boot_watchdog.sh` 发现 test.sh 缺失/损坏时，会把它**重置成安全最小版**（只留 telnetd + xwebd + watchdog，**不含**我们的持久化两行），并 `chmod 755`。
2. Panel 的「自启动」开关只增删 xwebd 一行，不会破坏其余内容。

所以看到「唤醒昨天好、今天又不灵」，先怀疑 test.sh 被重置了。

---

## ⚠️ 绝对不要用 `/api/upload` 上传 `test.sh`

这条是读源码确认的，不是猜：

`handle_upload_raw` → `mkstemp()`（mode **0600**）→ `rename()` 覆盖目标。
**可执行位一定丢失。** 开机脚本变成不可执行 = 重启后 telnet / profile 恢复 / LD_LIBRARY_PATH 全失效，
比不传更糟。`test.sh` 只能用 shell 写：

```bash
telnet <设备IP>          # 无密码 root shell
cat > /var/upgrade/test.sh <<'EOF'
（内容见 firmware/test.sh）
EOF
chmod 755 /var/upgrade/test.sh
```

补丁 `.so` 用 `/api/upload` 没问题 —— 共享库只需被 root 读取，0600 足够。

---

## 验证（重启后约 60 秒）

```bash
curl -s "http://localhost:3000/api/logs?lines=500" \
  | grep -E 'asr_engine_init|wakeup_init|唤醒检测已启动'
```

期望三行：

```
asr_engine_init成功, handle=0x........
wakeup_init 返回值=0
启动唤醒检测=1
```

对着设备喊「智伴智伴」应能唤醒。想确认「重启后自动生效」而不是「这次碰巧」，
**再重启一次**复验：`/tmp/saveprofile.txt` 的时间戳应当等于开机时刻。

---

## 撤销修复

设备侧没有删除文件的 HTTP 接口，只能 telnet：

```bash
rm -f /var/upgrade/libsair_asr.so     # 移除补丁 so，sair 回落到 /usr/lib 原版（唤醒会再次失效）
rm -f /tmp/saveprofile.txt
# 再把 test.sh 里两行持久化去掉（或直接还原成最小版）
```

---

## 留档在哪

| 位置 | 内容 | 性质 |
|---|---|---|
| `firmware/`（本地） | 4 个原始文件 + `README.md` | 明文，被 `.gitignore` 挡住，**不进公开仓库** |
| `firmware/vault.tar.enc` | 上述 5 个文件的 AES-256 密文包（20 KB） | **已入库**，本地目录删了也还在 GitHub 上 |
| `firmware/checksums.txt` | 4 个 md5（两列，兼容 `md5sum -c`） | **已入库**，解包后据此验真 |
| `projects/_vault/xiaozhi-zhiban-1x/` | 明文主副本（仓库外） | 防 `git clean -xfd` 和误删仓库目录 |
| 密码管理器 | 密文包口令 + `saveprofile.txt` 全文 | 唯一的不可再生资产（252 B，厂商已倒闭） |

解包（**用两步，别用 `<(openssl …)` 进程替换** —— 实测会报 `tar: /dev/fd/NN: Bad file descriptor`）：

```bash
cd projects/xiaozhi-zhiban-1x
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
  -in firmware/vault.tar.enc -out /tmp/_vault.tgz -pass pass:<口令>
tar xzf /tmp/_vault.tgz -C firmware/ && rm -f /tmp/_vault.tgz
cd firmware && md5sum -c checksums.txt     # Linux；macOS 用上一节的两列比对法
```
