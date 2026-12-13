#!/usr/bin/env python3
"""智伴设备资源监控 —— 排查卡顿 / 自动重启用。

每秒轮询设备 HTTP 接口，把 mem_free / cached / CPU / 电量 / 音乐进程 RSS
落到本地 CSV（设备硬复位也不会丢数据）；结束后打印摘要。

用法：
    python3 dev_monitor.py                      # 默认 192.168.1.19:8080，无限跑，Ctrl-C 停
    python3 dev_monitor.py --duration 600       # 跑 10 分钟自动收尾
    python3 dev_monitor.py --host 192.168.1.19:8080 --interval 2 --out /tmp/run1.csv

判读要点：
    - note=REBOOT 说明 uptime 回退，拿该行之前的采样看复位前曲线
    - mem_free < 1200KB 时播放/传输有风险（实测 8MB 播放最低 1048KB 仍正常）
    - CPU 长期 >70% 且 mem_free 下滑 → 疑似泄漏
"""

import argparse
import csv
import json
import sys
import time
import urllib.request


def get(base, path, timeout=3):
    with urllib.request.urlopen(base + path, timeout=timeout) as r:
        return json.load(r)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--host', default='192.168.1.19:8080')
    ap.add_argument('--interval', type=float, default=1.0)
    ap.add_argument('--out', default='dev_monitor.csv')
    ap.add_argument('--duration', type=float, default=0, help='0 = 一直跑')
    args = ap.parse_args()

    base = 'http://' + args.host
    try:
        get(base, '/api/system')
    except Exception as e:
        sys.exit(f'连不上设备 {base}：{e}')

    out = open(args.out, 'w', newline='')
    w = csv.writer(out)
    w.writerow(['ts', 'uptime_s', 'mem_free_kb', 'mem_cached_kb',
                'cpu', 'bat', 'player_rss', 'note'])
    out.flush()

    last_uptime = None
    player_rss = ''
    reboots = []
    i = 0
    start = time.time()
    print(f'监控 {base} → {args.out}（间隔 {args.interval}s，Ctrl-C 结束）')

    try:
        while True:
            if args.duration and time.time() - start >= args.duration:
                break
            note = ''
            try:
                d = get(base, '/api/system')
                up = d['uptime_s']
                if last_uptime is not None and up < last_uptime:
                    note = 'REBOOT'
                    reboots.append((time.strftime('%H:%M:%S'), up, last_uptime))
                    print(f'⚠ {time.strftime("%H:%M:%S")} 检测到重启 '
                          f'（uptime {last_uptime} → {up}）')
                last_uptime = up
                if i % 5 == 0:
                    try:
                        for it in get(base, '/api/processes').get('processes', []):
                            if 'music' in it.get('name', ''):
                                player_rss = it.get('rss', '')
                    except Exception:
                        pass
                w.writerow([time.strftime('%H:%M:%S'), up, d['mem_free_kb'],
                            d['mem_cached_kb'], d['cpu_usage'],
                            d['battery_cap'], player_rss, note])
            except Exception as e:
                w.writerow([time.strftime('%H:%M:%S'), '', '', '', '', '', '',
                            'ERR ' + type(e).__name__])
            out.flush()
            i += 1
            time.sleep(args.interval)
    except KeyboardInterrupt:
        pass
    finally:
        out.close()

    rows = [r for r in list(csv.reader(open(args.out)))[1:] if r[2].isdigit()]
    if not rows:
        print('没有有效采样')
        return
    mf = [int(r[2]) for r in rows]
    cp = [int(r[4]) for r in rows]
    low = min(rows, key=lambda r: int(r[2]))
    print(f'\n采样 {len(rows)} 条，{rows[0][0]} → {rows[-1][0]}')
    print(f'mem_free  min/avg/max = {min(mf)}/{sum(mf)//len(mf)}/{max(mf)} KB'
          f'（最低点 {low[0]}，当时 CPU {low[4]}%）')
    print(f'CPU       avg/max = {sum(cp)//len(cp)}/{max(cp)}%')
    print(f'重启次数 = {len(reboots)}')


if __name__ == '__main__':
    main()
