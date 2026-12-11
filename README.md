# 智伴 1X 语音唤醒修复（xiaozhi-zhiban wakeup fix）

解决智伴教育机器人 1X（GS705B）刷入开源 [xiaozhi-zhiban](https://github.com/moyu929/xiaozhi-zhiban) 固件后
**手动唤醒可对话、但喊「智伴智伴」无法语音唤醒**的问题。

## 一句话结论

根因不是唤醒词、不是配置参数、也不是编译问题，而是**思必驰（DUI）云端授权服务因智伴倒闭而关停**，
导致 `asr_engine_init()` 每次启动都返回 NULL，语音引擎从未起来。
解法：**patch `libsair_asr.so` 跳过失效的云端 pre_auth 校验 + 用设备自带 profile 补全本地凭据**，两件事叠加，已实测唤醒成功并持久化。

## 仓库内容

```
.
├── README.md                        本文件
├── docs/ANALYSIS.md                 完整分析：排查路径、三次证伪、根因、解法、验证、回退、复现步骤
├── scripts/patch_libsair_asr.py     补丁生成脚本（4 字节 bne→nop，带版本校验）
└── firmware/                        设备文件留档（含敏感凭据，已 gitignore，不进公开仓库）
    └── README.md                    留档清单 + 重新 dump 的方法
```

## 快速复现（需已在设备上拿到 root shell）

```bash
# 1. 从设备 dump 原始 so，打补丁
python3 scripts/patch_libsair_asr.py <原始libsair_asr.so>

# 2. 上传补丁 so 到 /var/upgrade（LD_LIBRARY_PATH 优先加载），放 profile 到 /tmp
cp -f /usr/local/resource/duilite/saveprofile.txt /tmp/saveprofile.txt

# 3. 触发 sair 热部署（不要用 kill！）
echo '{"cmd":"upgrade"}' > /tmp/sair_cmd.json

# 4. 验证
grep -E 'asr_engine_init|wakeup_init|启动唤醒检测' /var/upgrade/xiaozhi.log
```

完整细节（含开机脚本持久化、回退、其他方案评估）见 [`docs/ANALYSIS.md`](docs/ANALYSIS.md)。

## 关键校验值

| 文件 | md5 |
|---|---|
| `libsair_asr.so`（原始） | `3543714fd4a607be1e9e4db29830859e` |
| `libsair_asr_patched.so` | `f6b2afba4c72892d0356dd7aafe7e0df` |
| `saveprofile.txt` | `ce17e9cc7ecd2cd72696f179e557d492` |

## 免责声明

本项目为个人研究性质的技术记录。涉及的闭源库与授权凭据来自作者自有设备，仅用于恢复该设备功能；
分发、使用闭源二进制与凭据请自行评估版权与合规风险。作者与智伴、思必驰无任何关联。
