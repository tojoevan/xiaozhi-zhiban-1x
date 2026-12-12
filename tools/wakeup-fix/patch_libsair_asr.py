#!/usr/bin/env python3
"""
为智伴 1X (GS705B) 的 libsair_asr.so 打补丁：绕过失效的思必驰云端 pre_auth 校验。

原理：asr_engine_init 在 0x2270 处有一条 `bne 0x2f9c`——
当 get_service_license 失败（云端授权已关停）时跳转到返回 NULL 的分支，
导致语音唤醒引擎永远初始化失败。把它改成 NOP 后，流程继续往下走，
配合 /tmp/saveprofile.txt（设备自带凭据）即可初始化成功。

仅改 4 字节：文件偏移 0x2270，49 03 00 1a -> 00 f0 20 e3 (ARM NOP)

用法：
    python3 patch_libsair_asr.py <原始so路径> [输出路径]
默认输出：<原始so路径同目录>/libsair_asr_patched.so

校验：
    - 文件大小必须 19300 字节（对应 sair 4.1.5 的 so）
    - 0x2270 原始字节必须是 49 03 00 1a（bne），否则拒绝打补丁（版本不匹配）
    - 已打过补丁（字节已是 00 f0 20 e3）则提示并跳过
"""
import sys
import os

PATCH_OFFSET = 0x2270
ORIGINAL = bytes.fromhex("4903001a")   # bne 0x2f9c
PATCHED = bytes.fromhex("00f020e3")    # nop
EXPECT_SIZE = 19300


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)

    src = os.path.abspath(sys.argv[1])
    dst = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else os.path.join(
        os.path.dirname(src), "libsair_asr_patched.so")

    if not os.path.isfile(src):
        print(f"[ERROR] 源文件不存在: {src}")
        sys.exit(1)

    data = bytearray(open(src, "rb").read())
    if len(data) != EXPECT_SIZE:
        print(f"[ERROR] 文件大小 {len(data)} != 预期 {EXPECT_SIZE}，可能是不同版本的 so，拒绝打补丁")
        sys.exit(1)

    cur = bytes(data[PATCH_OFFSET:PATCH_OFFSET + 4])
    if cur == PATCHED:
        print(f"[INFO] 0x{PATCH_OFFSET:X} 已是补丁字节，无需重复打补丁")
    elif cur == ORIGINAL:
        data[PATCH_OFFSET:PATCH_OFFSET + 4] = PATCHED
        print(f"[OK] 0x{PATCH_OFFSET:X}: {ORIGINAL.hex()} -> {PATCHED.hex()}")
    else:
        print(f"[ERROR] 0x{PATCH_OFFSET:X} 字节为 {cur.hex()}，既非原始值 {ORIGINAL.hex()} "
              f"也非补丁值 {PATCHED.hex()}，版本不匹配，拒绝打补丁")
        sys.exit(1)

    if os.path.exists(dst) and os.path.abspath(dst) == os.path.abspath(src):
        print("[ERROR] 输出路径不能覆盖源文件（请保留原始 so 作为回退）")
        sys.exit(1)

    open(dst, "wb").write(data)
    import hashlib
    print(f"[OK] 已生成: {dst}")
    print(f"     md5: {hashlib.md5(data).hexdigest()}")
    print(f"     部署: 传到设备 /var/upgrade/libsair_asr.so（LD_LIBRARY_PATH 优先加载）")


if __name__ == "__main__":
    main()
