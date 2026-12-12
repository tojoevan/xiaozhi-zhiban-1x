# 智伴 1X 语音唤醒修复工具

本目录是 `dev` 分支内置的唤醒修复工程化产物。完整排查过程与证据见 **`main` 分支** 的 [`docs/ANALYSIS.md`](https://github.com/tojoevan/xiaozhi-zhiban-wakeup-fix/blob/main/docs/ANALYSIS.md)。

## 一句话原理

智伴（GS705B）刷开源 `sair` 后，唤醒词检测链路缺的不是源码参数，而是**引擎初始化内的云端授权校验**：思必驰 DUI 授权服务随厂商倒闭关停，`libsair_asr.so` 的 `asr_engine_init` 在 `pre_auth` 阶段拿不到有效授权即 `return NULL`，导致 `wakeup_init` 返回 -1，主循环永不启动唤醒检测（面板按键唤醒不受影响，故仍能对话）。

修复需**两件事同时成立**，缺一不可：

| # | 动作 | 作用 |
|---|---|---|
| 1 | patch `libsair_asr.so` 的 `0x2270` 处 `bne` → `NOP` | 跳过授权失败分支，让流程继续读本地 profile |
| 2 | 把 `/usr/local/resource/duilite/saveprofile.txt` 拷到 `/tmp/saveprofile.txt` | 引擎期望路径在 tmpfs，重启即失，需开机脚本补位 |

## 文件说明

| 文件 | 用途 |
|---|---|
| `patch_libsair_asr.py` | 对原始 `libsair_asr.so` 打 4 字节补丁，输出可校验的 patched 版本 |
| `boot-script.sh` | 设备 `/var/upgrade/test.sh` 实例：开机恢复 profile + `LD_LIBRARY_PATH` 优先加载 patched so |

## 使用步骤

```bash
# 1) 从设备取原始 so（只读）
adb pull /usr/lib/libsair_asr.so ./libsair_asr.so          # 或有 telnet/网络通道时用 dd
# 2) 打补丁（脚本自带原字节校验，防止误用在别的版本上）
python3 patch_libsair_asr.py ./libsair_asr.so ./libsair_asr.patched.so
# 3) 放到可写目录，利用 sair 已有的 LD_LIBRARY_PATH=/var/upgrade 优先加载
#    （/usr/lib 是只读分区，不要试图覆盖）
# 4) 重启进程让其重新 dlopen（优先用 sair 自带热部署：/tmp/sair_cmd.json 写入 {"cmd":"upgrade"}）
```

验证：日志出现 `asr_engine_init成功` → `wakeup_init 返回值=0` → `唤醒检测已启动`；喊唤醒词「**智伴智伴**」（不是「小智小智」，唤醒词不可自定义）。

## 回退

删除 `/var/upgrade/libsair_asr.so` 并重启进程，即刻回到原版（`/usr/lib` 的 so 未被改动过）。`/tmp/saveprofile.txt` 为临时文件，重启自动消失。

## 注意

- **`libsair_asr.so` 与 `saveprofile.txt` 均为厂商资产且凭据绑定设备，不随本仓库分发**，需从自己设备 dump；dump 方法和 md5 记录见 `main` 分支 `firmware/README.md`。
- 源码层的 `MAJOR_CONFIG` / `DCHECK_CONFIG` 读取补丁（曾尝试）**已证伪**：反汇编确认 `asr_engine_init` 入参被内部覆盖，引擎自读配置，改源码传参无效。本分支未包含该改动。
- 唤醒词检测本身是**本地**能力（`wakeup.bin` + VAD），不依赖云端；云端只卡在初始化授权这一道关。
