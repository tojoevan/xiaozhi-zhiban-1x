#!/bin/bash
# 把本地音乐传到智伴 TF 卡的原生播放目录，并逐首校验。
#
# 用法:
#   ./push_music.sh 歌曲1.mp3 [歌曲2.mp3 ...]
#   ./push_music.sh -t ~/Music/某专辑/          # -t 先转码成 64k 单声道
#   ./push_music.sh -t -d /mnt/card/story_music/playlist/sdcard ~/Music/某专辑/
#
# 环境变量:
#   ZB_HOST      设备地址，默认 192.168.1.19
#   ZB_LOCAL_IP  本机局域网 IP，默认自动取 en0/en1
#   ZB_HTTP_PORT 临时 HTTP 端口，默认 8899
#
# 为什么必须传到 playlist/sdcard：
#   story_music/file/ 会在每次开机时被原生服务清空（2026-12-13 四位置对照实验证实），
#   playlist/sdcard/ 重启后文件仍在，且能被原生界面列出并播放。
set -uo pipefail

HOST=${ZB_HOST:-192.168.1.19}
PORT=${ZB_HTTP_PORT:-8899}
LOCAL_IP=${ZB_LOCAL_IP:-$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)}
DEST=/mnt/card/story_music/playlist/sdcard
TRANSCODE=0
HERE=$(cd "$(dirname "$0")" && pwd)
SHELL_PY="$HERE/dev_shell.py"

while getopts "td:h" opt; do
  case $opt in
    t) TRANSCODE=1 ;;
    d) DEST=$OPTARG ;;
    h) sed -n '2,20p' "$0"; exit 0 ;;
    *) exit 1 ;;
  esac
done
shift $((OPTIND - 1))

[ $# -eq 0 ] && { echo "没有指定文件"; exit 1; }
[ -z "$LOCAL_IP" ] && { echo "取不到本机局域网 IP，请设置 ZB_LOCAL_IP"; exit 1; }

# 展开目录参数
FILES=()
for p in "$@"; do
  if [ -d "$p" ]; then
    while IFS= read -r f; do FILES+=("$f"); done < <(find "$p" -maxdepth 2 -type f -iname '*.mp3')
  else
    FILES+=("$p")
  fi
done
[ ${#FILES[@]} -eq 0 ] && { echo "没找到 mp3"; exit 1; }

echo "设备 $HOST | 本机 $LOCAL_IP:$PORT | 目标 $DEST | 共 ${#FILES[@]} 首"
curl -s -m 5 "http://$HOST:8080/api/system" > /dev/null || { echo "设备连不上 http://$HOST:8080"; exit 1; }

STAGE=$(mktemp -d /tmp/zbmusic.XXXXXX)
SRV_PID=""
cleanup() {
  if [ -n "$SRV_PID" ]; then kill "$SRV_PID" 2>/dev/null; wait "$SRV_PID" 2>/dev/null; fi
  rm -rf "$STAGE"
}
trap cleanup EXIT

# 准备待传文件（文件名统一改成 ASCII 安全形式，传完再改回原名）
i=0
NAMES=()
for f in "${FILES[@]}"; do
  i=$((i+1))
  base=$(basename "$f")
  stage="$STAGE/$i.mp3"
  if [ $TRANSCODE -eq 1 ]; then
    ffmpeg -y -loglevel error -i "$f" -ac 1 -ar 22050 -b:a 64k "$stage" || { echo "转码失败: $f"; continue; }
  else
    cp "$f" "$stage"
  fi
  NAMES+=("$i|$base")
done

[ ${#NAMES[@]} -eq 0 ] && { echo "没有可传文件"; exit 1; }

cd "$STAGE"
python3 -m http.server "$PORT" --bind "$LOCAL_IP" > /dev/null 2>&1 &
SRV_PID=$!
sleep 1.5

python3 "$SHELL_PY" --host "$HOST" "mkdir -p $DEST" > /dev/null

ok=0; fail=0
for entry in "${NAMES[@]}"; do
  idx=${entry%%|*}; base=${entry#*|}
  lmd5=$(md5 -q "$STAGE/$idx.mp3")
  echo -n "→ $base  "
  python3 "$SHELL_PY" --host "$HOST" --timeout 300 \
    "wget -q -O '$DEST/$idx.mp3' 'http://$LOCAL_IP:$PORT/$idx.mp3'; echo rc=\$?" > /dev/null 2>&1
  rmd5=$(python3 "$SHELL_PY" --host "$HOST" "md5sum '$DEST/$idx.mp3' 2>/dev/null | cut -d' ' -f1" \
         | grep -oE '^[0-9a-f]{32}' | head -1)
  if [ "$lmd5" = "$rmd5" ]; then
    # 校验通过后再改成原始中文文件名
    python3 "$SHELL_PY" --host "$HOST" "mv '$DEST/$idx.mp3' '$DEST/$base'" > /dev/null 2>&1
    echo "✅ ${lmd5:0:8}"
    ok=$((ok+1))
  else
    echo "❌ 校验不符 (本地 ${lmd5:0:8} / 设备 ${rmd5:0:8})"
    fail=$((fail+1))
  fi
done

n=$(python3 "$SHELL_PY" --host "$HOST" "sync; sync; ls $DEST | wc -l" \
    | tr -d '\r' | grep -xE '[[:space:]]*[0-9]+[[:space:]]*' | tail -1 | tr -d ' ')
echo "落盘完成，目录现有 ${n:-?} 个文件"

echo "成功 $ok 首，失败 $fail 首"
[ "$fail" -eq 0 ]
