#!/bin/sh
# 小智·智伴 开机自启脚本
# 由Panel控制面板自动创建

# Telnet服务（远程调试）
busybox telnetd -p 23 -l /bin/sh

# 恢复思必驰授权profile到tmpfs (语音唤醒必需, 智伴倒闭后用设备自带凭据绕过云端授权)
[ -f /usr/local/resource/duilite/saveprofile.txt ] && cp -f /usr/local/resource/duilite/saveprofile.txt /tmp/saveprofile.txt 2>/dev/null

# 使用patch过的ASR引擎(绕过失效的云端pre_auth校验)
[ -f /var/upgrade/libsair_asr.so ] && export LD_LIBRARY_PATH=/var/upgrade:$LD_LIBRARY_PATH

# xwebd面板内核服务
if [ -x /var/upgrade/xwebd ]; then
    cd /var/upgrade && ./xwebd -d
fi

# 开机频率检测与自动回退
/var/upgrade/boot_watchdog.sh
