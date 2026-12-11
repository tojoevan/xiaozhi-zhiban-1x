# 智伴 1X（GS705B）语音唤醒失效：完整分析与解决方案

> 设备在刷入开源项目 [xiaozhi-zhiban](https://github.com/moyu929/xiaozhi-zhiban) 固件后，
> 面板手动唤醒可正常对话，但喊「智伴智伴」无法语音唤醒。
> 本文记录从现象到根因的完整排查、三次假设被证伪的过程、最终解法与持久化部署。
>
> 关键词：`asr_engine_init`、思必驰 DUI/DDS 云端授权、`libsair_asr.so`、`saveprofile.txt`、pre_auth、ARM 二进制 patch

---

## 一、现象与背景

| 项目 | 状态 |
|---|---|
| 设备 | 智伴教育机器人 1X（GS705B），厂商已倒闭 |
| 固件 | 开源 xiaozhi-zhiban（sair 4.1.5 + xwebd 1.6.0） |
| 手动唤醒（面板/物理按键） | ✅ 正常，可连小智平台对话 |
| 语音唤醒「智伴智伴」 | ❌ 完全无反应 |
| GitHub 同类问题 | [Issue #3「语音助手asr_engine_init失败」](https://github.com/moyu929/xiaozhi-zhiban/issues/3)，同症状、0 回复、恢复出厂重刷无效 |

**关键分野**：手动唤醒（`cmd=wakeup` → `pending_wakeup=1`）与语音唤醒（麦克风 → ASR 引擎 → `ASR_EVENT_WAKEUP`）是两条独立链路。手动能聊只证明后半段（云端对话/TTS）正常，问题 100% 在前半段的语音检测引擎。

---

## 二、排查路径（含三次被证伪的假设）

### 决定性证据：引擎每次启动都初始化失败

从设备 `/var/upgrade/xiaozhi.log` 全文（368KB）中，每一次启动都是同一个错：

```
[I][WAKEUP] 产品ID: 278577032
[I][WAKEUP] ASR引擎符号加载完成
[I][WAKEUP] ASR回调注册完成
[E][WAKEUP] asr_engine_init失败          ← 致命点
[I][INIT]   wakeup_init 返回值=-1
```

`wakeup_init=-1` → `initialized=0` → 主循环永远不调 `wakeup_start` → 语音检测从未开始。
而日志里所有唤醒都是 `[IPC] 唤醒按钮 0x39`（物理按键，type=1），没有一条 `检测到唤醒!`（ASR 事件）。

### 拿设备 root shell 的手段（全程只读）

- 面板 API `localhost:3000` 可连设备（192.168.1.19）
- 设备 `/var/upgrade/test.sh` 含 `busybox telnetd -p 23 -l /bin/sh` → **无密码 root shell**
- 注意：`nc -z` 在这台 busybox 上是误报，端口其实都开着（curl 实测为准）

### 三次假设的证伪过程

| # | 假设 | 验证方法 | 结论 |
|---|---|---|---|
| 1 | 唤醒词喊错了（应是「智伴智伴」非「小智小智」） | README + 源码 `wakeup_module.c:128` | ❌ 词对，但引擎根本没起来，喊什么都没用 |
| 2 | 配置参数缺失：`MAJOR_CONFIG`/`DCHECK_CONFIG` 空串传给引擎 | 改 `load_config` 加两行 `get_config`，本地 clang 交叉编译热更新 | ❌ 日志显示参数读对了（`ret=32, val=1,0,0,0,...`），**仍失败**；反汇编发现 `asr_engine_init` 一进函数就覆盖入参指针，**全程不用外部传入的 `asr_config_t`**，自己内部调 `get_config` |
| 3 | product_id / 资源文件不对 | dump `/etc/user/def_config.bin`，核对 product_id=278577032、VAD=`vad_bnn.bin`、wakeup.bin/AEC/UDA 齐全 | ❌ 配置和资源都正确 |

**关键修正**：假设 2 的证伪推翻了"重新编译能解决"的判断——引擎不看入参，改源码传参是南辕北辙。真正的锁在引擎内部的云端授权。

---

## 三、真正根因：思必驰 DDS 云端授权失效

用 brew llvm 反汇编 `libsair_asr.so`（ARM uClibc ELF32），抓 `asr_engine_init`（0x20d4–0x2f90）的授权分支；再从设备 `dmesg` 抓引擎 stdout，得到完整失败链：

```
Enter func:asr_engine_init
ERROR(errno=9)-asr_engine.c,734,pre_auth--- write profile finish!   ← 云端 pre_auth 失败
auth cfg: {"productId":"278577032","savedProfile":"/tmp/saveprofile.txt",
           "devInfo":{"customerDeviceId":"","loginTime":"..."}}
decrypt device profile failed                    ← /tmp/saveprofile.txt 不存在，解密失败
deviceProfile or productKey is needed            ← 没有有效 profile
[约1秒后] [ASR] check auth error                  ← 二次校验失败 → return NULL
```

引擎初始化分两道关：

1. **pre_auth**：向思必驰云端 `oauth2.duiopen.com` 验授权。智伴倒闭 → 云端服务关停 → 必然失败。
   - 设备能 DNS 解析到 `47.114.96.117`（ping 通 14ms），但 TCP 80/443 都连不上 → 接口已关停。
   - 反汇编：`get_service_license` 返回非 0 → `0x2258` 把 `r7=-1` → `0x2270` 的 `bne` 跳到 `0x2f9c` 返回 NULL。
2. **profile 解密**：引擎读 `/tmp/saveprofile.txt`（tmpfs，原本不存在）。

两道关任一失败，`asr_engine_init` 返回 NULL，语音唤醒全线失效。这就是"别人可以、你不行"的真相——别人设备的授权链还有效（或用了作者那台特定固件的有效凭据）。

---

## 四、最终解法（两件事叠加，缺一不可）

### 1. Patch `libsair_asr.so`：跳过失效的 pre_auth 校验

把返回 NULL 的跳转改成 NOP：

| 项 | 值 |
|---|---|
| 文件偏移 | `0x2270` |
| 原始字节 | `49 03 00 1a`（ARM `bne 0x2f9c`） |
| 补丁字节 | `00 f0 20 e3`（ARM `nop`） |
| 原始 so md5 | `3543714fd4a607be1e9e4db29830859e`（19300 字节） |
| 补丁后 md5 | `f6b2afba4c72892d0356dd7aafe7e0df` |

> 选择 patch `0x2270` 而非更早的 `0x21f4`：两处授权失败路径都汇聚到 `0x2270` 的 `bne`，改这一处覆盖最全。
> `r7=-1` 虽保留，但 `0x2320` 处会重新赋值 r7，patch 只影响这一次判断，后续逻辑正常。

生成补丁（脚本见 `scripts/patch_libsair_asr.py`，带大小/字节校验，防止版本误用）：

```bash
python3 scripts/patch_libsair_asr.py <设备上拷出的原始libsair_asr.so>
```

### 2. 补全授权凭据：把设备自带 profile 放到引擎期望路径

设备上有一份 2020 年的加密凭据 `/usr/local/resource/duilite/saveprofile.txt`（252 字节，md5 `ce17e9cc7ecd2cd72696f179e557d492`），
但引擎读的是 `/tmp/saveprofile.txt`。拷贝过去即可：

```bash
cp -f /usr/local/resource/duilite/saveprofile.txt /tmp/saveprofile.txt
```

> ⚠️ 该 profile 绑定 deviceName（SDK 里有 `devInfo's deviceName and profile's deviceName is different`），
> 因此**只能用设备自带的这份**，换别的设备的 profile 无效。这也是"提取通用授权"方案行不通的原因。

### 部署（不碰只读系统分区）

`/usr/lib` 是只读文件系统，无法覆盖原 so。利用 sair 进程的 `LD_LIBRARY_PATH=/var/upgrade:`（可写且优先加载）：

```bash
# 1. 上传补丁 so 到设备可写目录（Panel 的 /api/upload，X-Filename 头 + 裸 body）
curl -X POST http://192.168.1.19:8080/api/upload \
  -H "Content-Type: application/octet-stream" \
  -H "X-Filename: libsair_asr.so" \
  --data-binary @libsair_asr_patched.so

# 2. 放 profile
cp -f /usr/local/resource/duilite/saveprofile.txt /tmp/saveprofile.txt

# 3. 触发 sair 自带热部署（cmd.json + execvp，PID 不变）
echo '{"cmd":"upgrade"}' > /tmp/sair_cmd.json
```

> 不要用 `kill` 重启 sair——实测会让它卡在半死状态（事件循环退出、只剩 MEM 心跳线程），
> 必须整机 reboot 才能恢复。用 `upgrade` 热部署才是正确姿势。

---

## 五、验证结果（铁证）

热部署后 `dmesg` 与日志：

```
[02:57:31.069][I][WAKEUP] asr_engine_init成功, handle=0xb6c15854
[02:57:31.072][I][INIT]   wakeup_init 返回值=0
[02:57:33.275][I][STATE]  唤醒冷却完成 (1601ms), 启动唤醒检测
[02:57:33.275][I][WAKEUP] 唤醒检测已启动
```

源码里本就有降级路径 `ASR未认证初始化完成, 直接启动 (DUI认证不影响唤醒词功能)`——唤醒词检测是本地的（`wakeup.bin`），不需要云端，只是引擎初始化此前一直失败没走到这一步。

**实测确认：喊「智伴智伴」可成功唤醒并进入对话。**

---

## 六、持久化（重启后自动恢复）

`/tmp` 是 tmpfs，重启丢失 profile，唤醒会再次失效。在开机脚本 `/var/upgrade/test.sh`（sair 启动前）加两行：

```sh
# 恢复思必驰授权profile到tmpfs (语音唤醒必需, 智伴倒闭后用设备自带凭据绕过云端授权)
[ -f /usr/local/resource/duilite/saveprofile.txt ] && cp -f /usr/local/resource/duilite/saveprofile.txt /tmp/saveprofile.txt 2>/dev/null

# 使用patch过的ASR引擎(绕过失效的云端pre_auth校验)
[ -f /var/upgrade/libsair_asr.so ] && export LD_LIBRARY_PATH=/var/upgrade:$LD_LIBRARY_PATH
```

**完整 reboot 验证通过**：全新启动（PID 206→217）后，`/tmp/saveprofile.txt` 时间戳为开机时刻，`asr_engine_init成功`、`wakeup_init 返回值=0`、`唤醒检测已启动` 全部自动恢复，无需人工干预。

> 踩坑：用 `sed -i '...#i...\n...'` 在 busybox 上 `\n` 被解释成字面 `n`，注释和命令粘成一行导致失效。
> 正确做法是用 heredoc（`cat > file << 'EOF'`）重写整段。

---

## 七、回退方法

全程不碰只读系统分区，回退极简单：

```bash
rm -f /var/upgrade/libsair_asr.so          # 移除补丁 so，恢复加载 /usr/lib 原版
cp -f /var/upgrade/test.sh.bak_20261212 /var/upgrade/test.sh   # 恢复原开机脚本
rm -f /tmp/saveprofile.txt                 # 清掉注入的 profile
# 重启 sair 或整机 reboot
```

设备侧备份：`/var/upgrade/sair.bak_20261212`（原 sair）、`test.sh.bak_20261212`（原开机脚本）。
本地留档见本仓库 `firmware/`（原始/补丁 so、profile、开机脚本，md5 见第五节与文件清单）。

---

## 八、可复现步骤汇总（给同样困境的人）

1. **确认症状**：日志搜 `asr_engine_init失败` + 所有唤醒都是 `唤醒按钮 0x39`（物理按键）。
2. **拿 shell**：设备 `telnet 192.168.1.19`（无密码，来自 test.sh 的 telnetd）。
3. **dump 原始 so**：`cp /usr/lib/libsair_asr.so /var/upgrade/`，再通过 Panel `/api/files/download` 取回本地。
4. **打补丁**：`python3 scripts/patch_libsair_asr.py <原始so>`，校验输出 md5 = `f6b2afba...`。
5. **上传部署**：so → `/var/upgrade/libsair_asr.so`；profile → `/tmp/saveprofile.txt`。
6. **热部署**：`echo '{"cmd":"upgrade"}' > /tmp/sair_cmd.json`。
7. **验证**：`grep -E 'asr_engine_init|wakeup_init|启动唤醒检测' /var/upgrade/xiaozhi.log`，再 `dmesg | grep -i asr`。
8. **持久化**：把第六节两行加进 `/var/upgrade/test.sh`，reboot 复验。

---

## 九、其他方案评估（为何没选）

| 方案 | 评估 |
|---|---|
| 重新编译 sair 传参 | ❌ 已证伪：引擎不用外部入参（反汇编确认） |
| 提取思必驰免费开发者 Key | ❌ 授权服务 oauth2.duiopen.com 已关停（TCP 80/443 不通） |
| 换开源 KWS（sherpa-onnx/porcupine） | ⚠️ 设备总内存 56MB、可用仅 2.2MB，模型很可能跑不动；ARM uClibc 移植量大 |
| 刷工厂测试固件 | ⚠️ 同样依赖可能已关停的授权服务器，且 2020 年固件难找 |

**Patch so + 自带 profile** 是改动最小、风险最低、可回退、且已实测成功的方案。

---

## 十、附：关键文件清单

| 文件 | md5 | 用途 |
|---|---|---|
| `firmware/libsair_asr.so`（原始） | `3543714fd4a607be1e9e4db29830859e` | 从设备 dump 的原版，回退/打补丁输入 |
| `firmware/libsair_asr_patched.so` | `f6b2afba4c72892d0356dd7aafe7e0df` | 补丁版，部署到 `/var/upgrade/` |
| `firmware/saveprofile.txt` | `ce17e9cc7ecd2cd72696f179e557d492` | 设备自带授权凭据，部署到 `/tmp/` |
| `firmware/test.sh` | `9d1c4eb60ce14bc203f52d5a17e1a5af` | 加了持久化两行的开机脚本 |

> 授权凭据与闭源 so 属设备厂商资产，仅作本地留档与研究用途；分发请自行评估合规风险。
