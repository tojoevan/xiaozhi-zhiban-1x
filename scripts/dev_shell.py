#!/usr/bin/env python3
"""通过 telnet 在智伴设备上执行 shell 命令。

用法:
    python3 dev_shell.py "ls /mnt/card"
    python3 dev_shell.py --host 192.168.1.19 --timeout 60 "wget -O /tmp/a http://..."

设备自带 busybox telnetd（23 端口）。若连不上，先用 xwebd 接口拉起：
    curl -X POST http://192.168.1.19:8080/api/services/toggle \
         -H 'Content-Type: application/json' \
         -d '{"service":"telnet","action":"enable"}'
"""
import argparse
import socket
import sys
import time


def sh(cmd, host="192.168.1.19", port=23, timeout=10):
    s = socket.create_connection((host, port), timeout=timeout)
    s.settimeout(timeout)
    time.sleep(0.5)
    # 吃掉 login banner
    try:
        s.settimeout(0.5)
        s.recv(4096)
    except Exception:
        pass
    s.settimeout(timeout)
    # 加宽终端，避免长行被折行打断
    s.sendall(b"stty cols 400\n")
    time.sleep(0.4)
    try:
        s.settimeout(0.5)
        s.recv(4096)
    except Exception:
        pass
    s.settimeout(timeout)
    s.sendall((cmd + "\necho __END__\n").encode())
    buf = b""
    end = time.time() + timeout
    while time.time() < end:
        try:
            d = s.recv(8192)
            if not d:
                break
            buf += d
            if b"__END__" in buf:
                break
        except socket.timeout:
            break
    s.close()
    return buf.decode("utf-8", "replace").replace("\r", "")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="192.168.1.19")
    ap.add_argument("--port", type=int, default=23)
    ap.add_argument("--timeout", type=int, default=10)
    ap.add_argument("cmd")
    a = ap.parse_args()
    try:
        print(sh(a.cmd, a.host, a.port, a.timeout))
    except Exception as e:
        print(f"连接失败 {a.host}:{a.port} — {e}", file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    main()
