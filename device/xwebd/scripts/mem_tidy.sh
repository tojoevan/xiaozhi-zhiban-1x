#!/bin/sh
# mem_tidy.sh - 条件式内存整理 (drop_caches -> compact_memory)
# 2026-12-13 实测结论: 单独 compact 无效; 必须先释放页缓存, 才有连续空间可迁移.
#   基线 1156K / 最大块 64K  --(只 compact)--> 仍是 64K
#        --(drop_caches)--> 3820K / 64K --(再 compact)--> 出现 128K/256K 大块
# 策略: 只在碎片化(maxblk<128K)或内存告急(free<900K)时动手, 且两次动作至少间隔 30 分钟,
#       避免周期性清空页缓存导致 squashfs 反复回读、CPU 抖动.
# 用法: mem_tidy.sh start|stop|status|run
# 持久化: /var/upgrade/mem_tidy.sh, 由 test.sh 开机调用

INTERVAL=300             # 检查周期(秒)
MAXBLK_LOW_KB=128        # 最大连续块低于此值视为碎片化
FREE_LOW_KB=900          # 可用内存低于此值视为告急
MIN_GAP=1800             # 两次实际动作的最小间隔(秒)
LOG=/var/upgrade/.mem_tidy.log
PIDF=/var/upgrade/.mem_tidy.pid
LASTAT=/var/upgrade/.mem_tidy.last
LOG_MAX=32768

maxblk_kb() {
    awk 'NR==1{b=0; for(i=5;i<=NF;i++){ if($i+0>0) b=4*2^(i-5) } print b; exit}' /proc/buddyinfo
}
memfree_kb() {
    awk '/^MemFree:/{print $2; exit}' /proc/meminfo
}
now_s() { date +%s; }

log_line() {
    echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"
    sz=$(ls -l "$LOG" 2>/dev/null | awk '{print $5}')
    if [ -n "$sz" ] && [ "$sz" -gt "$LOG_MAX" ]; then
        tail -c 8192 "$LOG" > "$LOG.tmp" 2>/dev/null && mv -f "$LOG.tmp" "$LOG"
    fi
}

do_tidy() {
    f0=$(memfree_kb); b0=$(maxblk_kb)
    echo 3 > /proc/sys/vm/drop_caches
    echo 1 > /proc/sys/vm/compact_memory
    f1=$(memfree_kb); b1=$(maxblk_kb)
    now_s > "$LASTAT"
    log_line "tidy free=${f0}K->${f1}K maxblk=${b0}K->${b1}K"
}

# --- 电池日志轮转: 插件自身 2MB 才轮转(且会再留 .old 一份), 对 9.8MB 分区过大 ---
# 插件每次 charge_log_once() 都是 open/write/close, 不长期持有 fd, 因此可安全 rename 替换.
CL_PATH=/var/upgrade/charge_log.csv
CL_MAX_KB=200            # 超过此值就裁到一半(约保留 100KB / 2600 行 / 4 天)
trim_charge_log() {
    [ -f "$CL_PATH" ] || return 0
    sz=$(ls -l "$CL_PATH" 2>/dev/null | awk '{print $5}')
    [ -n "$sz" ] || return 0
    lim=$((CL_MAX_KB * 1024))
    if [ "$sz" -gt "$lim" ]; then
        # sed '1d' 丢掉 tail -c 截断产生的不完整首行
        tail -c $((lim / 2)) "$CL_PATH" 2>/dev/null | sed '1d' > "$CL_PATH.tmp" 2>/dev/null
        if [ -s "$CL_PATH.tmp" ]; then
            mv -f "$CL_PATH.tmp" "$CL_PATH"
            log_line "trim charge_log.csv ${sz}B->$(ls -l "$CL_PATH" | awk '{print $5}')B"
        else
            rm -f "$CL_PATH.tmp"
        fi
    fi
    # 插件自轮转残留(.old)与 .csv 内容重复, 一并清掉
    [ -f "$CL_PATH.old" ] && rm -f "$CL_PATH.old"
    return 0
}

tick() {
    trim_charge_log
    f=$(memfree_kb); b=$(maxblk_kb)
    now=$(now_s)
    last=0
    [ -f "$LASTAT" ] && last=$(cat "$LASTAT" 2>/dev/null)
    [ -z "$last" ] && last=0
    elapsed=$((now - last))

    if [ "$b" -lt "$MAXBLK_LOW_KB" ] || [ "$f" -lt "$FREE_LOW_KB" ]; then
        if [ "$elapsed" -ge "$MIN_GAP" ]; then
            do_tidy
        fi
        # 间隔未到则静默跳过(避免每分钟一条噪声)
    else
        # 健康态: 每小时记一条, 保留趋势
        hh=$((now / 3600))
        hf=/var/upgrade/.mem_tidy.hour
        lasth=0
        [ -f "$hf" ] && lasth=$(cat "$hf" 2>/dev/null)
        if [ "$hh" != "$lasth" ]; then
            echo "$hh" > "$hf"
            log_line "ok free=${f}K maxblk=${b}K"
        fi
    fi
}

find_loop_pid() {
    for pp in /proc/[0-9]*; do
        pc=$(tr '\0' ' ' < "$pp/cmdline" 2>/dev/null)
        case "$pc" in
            *mem_tidy.sh\ loop*) echo "${pp#/proc/}"; return;;
        esac
    done
}

case "$1" in
    run)
        tick
        ;;
    start)
        if [ -f "$PIDF" ] && kill -0 "$(cat $PIDF)" 2>/dev/null; then
            echo "already running pid=$(cat $PIDF)"
            exit 0
        fi
        ex=$(find_loop_pid)
        if [ -n "$ex" ]; then
            echo "$ex" > "$PIDF"
            echo "already running pid=$ex"
            exit 0
        fi
        log_line "start interval=${INTERVAL}s maxblk_low=${MAXBLK_LOW_KB}K min_gap=${MIN_GAP}s"
        # 用独立 sh 跑 loop 模式, 这样 $$ 就是真实后台进程 PID(子 shell 里 $$ 仍是父 PID)
        sh "$0" loop &
        sleep 1
        echo "started pid=$(cat "$PIDF" 2>/dev/null)"
        ;;
    loop)
        echo $$ > "$PIDF"
        while true; do
            tick
            sleep "$INTERVAL"
        done
        ;;
    stop)
        if [ -f "$PIDF" ]; then
            kill "$(cat $PIDF)" 2>/dev/null && echo "stopped"
            rm -f "$PIDF"
        else
            echo "not running"
        fi
        ;;
    status)
        pid=""
        [ -f "$PIDF" ] && pid=$(cat "$PIDF" 2>/dev/null)
        echo "pid=${pid:-none}"
        echo "free=$(memfree_kb)K maxblk=$(maxblk_kb)K"
        echo "last_action=$( [ -f "$LASTAT" ] && cat "$LASTAT" || echo never )"
        echo "--- log tail ---"
        tail -6 "$LOG" 2>/dev/null
        ;;
    *)
        echo "usage: $0 start|stop|status|run"
        ;;
esac
