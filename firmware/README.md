# firmware/ — 设备固件留档（含敏感凭据，不进 git）

本目录保存从智伴 1X 设备（192.168.1.19）dump 的原始文件，用于研究、回退与复现。
**因含设备厂商闭源库和授权凭据，已通过 `.gitignore` 排除，不会推送到公开仓库。**

> 🔐 **本目录被删也不会丢**：`vault.tar.enc`（AES-256 密文包）与 `checksums.txt` 已入库。
> 解包命令、口令存放位置、重置后的一键恢复见 [`../docs/RESTORE.md`](../docs/RESTORE.md)。

| 文件 | 大小 | md5 | 说明 |
|---|---|---|---|
| `libsair_asr.so` | 19300 | `3543714fd4a607be1e9e4db29830859e` | 设备 `/usr/lib/` 原始 ASR 引擎（回退基准 / patch 输入） |
| `libsair_asr_patched.so` | 19300 | `f6b2afba4c72892d0356dd7aafe7e0df` | 补丁版（0x2270 bne→nop），部署到 `/var/upgrade/` |
| `saveprofile.txt` | 252 | `ce17e9cc7ecd2cd72696f179e557d492` | 设备自带授权凭据（`/usr/local/resource/duilite/`），部署到 `/tmp/` |
| `test.sh` | 726 | `9d1c4eb60ce14bc203f52d5a17e1a5af` | 加了持久化两行的开机脚本 |

## 如何重新从设备 dump

```bash
# 1. 无密码 root shell（test.sh 里的 busybox telnetd -p 23）
telnet 192.168.1.19

# 2. 在设备上把只读分区的文件拷到可写的 /var/upgrade
cp /usr/lib/libsair_asr.so /var/upgrade/_dump.so
cp /usr/local/resource/duilite/saveprofile.txt /var/upgrade/_profile.txt

# 3. 通过 Panel 文件下载接口取回（设备无 base64/od，走 HTTP 最可靠）
curl "http://localhost:3000/api/files/download?path=/var/upgrade/_dump.so" -o libsair_asr.so
curl "http://localhost:3000/api/files/download?path=/var/upgrade/_profile.txt" -o saveprofile.txt

# 4. 清理设备临时文件
rm -f /var/upgrade/_dump.so /var/upgrade/_profile.txt
```

## 生成补丁版

```bash
python3 ../scripts/patch_libsair_asr.py libsair_asr.so
# 输出 libsair_asr_patched.so，校验 md5 = f6b2afba4c72892d0356dd7aafe7e0df
```
