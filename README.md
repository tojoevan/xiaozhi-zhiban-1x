# 智伴 1X（GS705B）开发基座 · 语音唤醒修复

智伴教育机器人 1X 刷入开源 [xiaozhi-zhiban](https://github.com/moyu929/xiaozhi-zhiban) 固件后的**完整开发仓库**：
既记录了「手动唤醒可对话、喊唤醒词却没反应」这个坑的根因与修法，也把上游两个主要分支的完整代码镜像进来，
作为后续继续加强这台机器能力的基线。

## 分支地图

默认分支是 **`dev`**（开发主分支）；修复档案在 **`wakeup-fix`**。

| 分支 | 内容 | 用途 |
|---|---|---|
| `dev` | `upstream-develop` + `tools/wakeup-fix/`（已内置唤醒修复工具） | **默认分支 / 后续开发主分支** |
| `wakeup-fix` | 修复记录：分析文档、恢复方案、补丁脚本、设备留档密文包 | 问题档案（对外文章源） |
| `upstream-develop` | 上游 `moyu929/xiaozhi-zhiban` **develop** 完整历史（126 提交） | 上游同步对照 |
| `upstream-main` | 上游 **main** 完整历史 | 上游同步对照 |

> 命名注意：本仓库**没有 `main` 分支**。我们的 `wakeup-fix` 是修复档案，与上游 `main` 无关；
> 对应上游 `main` / `develop` 的是 `upstream-main` / `upstream-develop` 两个纯镜像分支。

```bash
# 开发用（默认分支，代码 + 修复工具都在）
git clone git@github.com:tojoevan/xiaozhi-zhiban-1x.git

# 只看/取修复档案与恢复方案
git clone -b wakeup-fix git@github.com:tojoevan/xiaozhi-zhiban-1x.git

# 同步上游更新
git fetch upstream            # 指向上游仓库
git push origin upstream/develop:upstream-develop
```

> 上游仓库的 437MB 交叉编译工具链由 `.gitignore` 排除，未随仓库分发；按上游 `README` 或
> `toolchain/` 下载脚本自取即可（下载源 `ChrisTheCoolHut/uClibc-Cross-Compilers` 实测仍存活）。

## 一句话结论（唤醒问题）

根因不是唤醒词、不是配置参数、也不是编译问题，而是**思必驰（DUI）云端授权服务随智伴倒闭而关停**，
`asr_engine_init()` 在 `pre_auth` 阶段拿不到有效授权即返回 NULL，语音引擎从未启动（按键唤醒走另一条链路，故仍能对话）。

解法：**patch `libsair_asr.so` 跳过失效的 pre_auth 校验 + 用设备自带 profile 补全本地凭据**，两件事叠加，
已实测唤醒成功并在重启后自动持久化。

## `wakeup-fix` 分支结构

```
.
├── docs/ANALYSIS.md                 完整分析：排查路径、三次证伪、根因、解法、验证、回退、复现步骤
├── docs/RESTORE.md                  重置/出厂后 2 分钟恢复唤醒（含不可自救场景与踩坑）
├── scripts/patch_libsair_asr.py     补丁生成脚本（4 字节 bne→nop，带版本校验）
├── scripts/restore_after_reset.sh   一键恢复：体检 + 上传补丁引擎 + 重启
└── firmware/                        设备文件留档（含敏感凭据，明文已 gitignore）
    ├── README.md                    留档清单 + 重新 dump 的方法
    ├── vault.tar.enc                ⭐ 全部留档的 AES-256 密文包（已入库，防本地目录被删）
    └── checksums.txt                ⭐ 4 个 md5 校验清单（已入库，解包后据此验真）
```

## 设备重置了怎么办

不需要重新逆向、重新打补丁 —— 补丁和授权凭据都已留档，密文包跟着仓库走：

```bash
./scripts/restore_after_reset.sh --check   # 体检
./scripts/restore_after_reset.sh           # 恢复（上传补丁引擎 → 重启）
```

详见 [`docs/RESTORE.md`](docs/RESTORE.md)。

## 快速复现（需已在设备上拿到 root shell）

```bash
# 1. 从设备 dump 原始 so，打补丁
python3 scripts/patch_libsair_asr.py <原始libsair_asr.so>

# 2. 上传补丁 so 到 /var/upgrade（LD_LIBRARY_PATH 优先加载），放 profile 到 /tmp
cp -f /usr/local/resource/duilite/saveprofile.txt /tmp/saveprofile.txt

# 3. 触发 sair 热部署（不要用 kill！会卡住事件循环）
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
开源固件部分版权归上游 [moyu929/xiaozhi-zhiban](https://github.com/moyu929/xiaozhi-zhiban) 及其 `LICENSE` 所有。
