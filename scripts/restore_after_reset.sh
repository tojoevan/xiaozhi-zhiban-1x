#!/usr/bin/env bash
# 智伴 1X 语音唤醒 —— 重置后一键恢复
#
# 目标：设备恢复出厂/重置后，不重新逆向、不重新生成补丁，几分钟内把唤醒修回来。
#
# 用法：
#   ./scripts/restore_after_reset.sh              # 动手恢复（上传补丁 so → 重启）
#   ./scripts/restore_after_reset.sh --check      # 只体检，不写设备
#   ./scripts/restore_after_reset.sh --no-reboot  # 上传但不重启
#   PANEL=http://192.168.1.19:8080 ./scripts/restore_after_reset.sh
#
# 依赖：curl。本地留档在 ../firmware/（明文不入 git；丢了从 vault.tar.enc 解）。
set -euo pipefail

PANEL="${PANEL:-http://localhost:3000}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FW="$ROOT/firmware"
NO_REBOOT=0

for arg in "$@"; do
  case "$arg" in
    --check)     MODE="check" ;;
    --no-reboot) NO_REBOOT=1 ;;
    -h|--help)   sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "未知参数: $arg" >&2; exit 2 ;;
  esac
done
MODE="${MODE:-apply}"

SO="$FW/libsair_asr_patched.so"
SH="$FW/test.sh"
PROFILE="$FW/saveprofile.txt"
SO_MD5=f6b2afba4c72892d0356dd7aafe7e0df
SH_MD5=9d1c4eb60ce14bc203f52d5a17e1a5af
PROFILE_MD5=ce17e9cc7ecd2cd72696f179e557d492

md5of() { if command -v md5sum >/dev/null 2>&1; then md5sum "$1" | awk '{print $1}'; else md5 -q "$1"; fi; }
say()   { printf '%s\n' "$*"; }
ok()    { printf '  \033[32m[ok]\033[0m %s\n' "$*"; }
bad()   { printf '  \033[31m[X]\033[0m %s\n' "$*"; }
warn()  { printf '  \033[33m[!]\033[0m %s\n' "$*"; }

# ---------------------------------------------------------------- 1. 本地留档
say ""
say "== 1/4 本地留档校验 =="
missing=0
check_file() { # $1=path $2=want_md5
  if [ ! -f "$1" ]; then bad "缺失 $(basename "$1")"; missing=1; return; fi
  local got; got="$(md5of "$1")"
  if [ "$got" = "$2" ]; then ok "$(basename "$1")  $(wc -c <"$1" | tr -d ' ')B  $got"
  else bad "$(basename "$1") md5 不符：期望 $2 / 实得 $got"; missing=1; fi
}
check_file "$SO"      "$SO_MD5"
check_file "$SH"      "$SH_MD5"
check_file "$PROFILE" "$PROFILE_MD5"
if [ "$missing" = 1 ]; then
  say ""
  say "留档不完整。从密文包解出（口令见密码管理器；勿用 <(openssl) 进程替换，实测报 Bad file descriptor）："
  say "  cd \"$ROOT\" && openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in firmware/vault.tar.enc -out /tmp/_vault.tgz -pass pass:<口令>"
  say "  tar xzf /tmp/_vault.tgz -C firmware/ && rm -f /tmp/_vault.tgz"
  exit 1
fi

# ---------------------------------------------------------------- 2. 面板可达
say ""
say "== 2/4 面板连通性 ($PANEL) =="
if ! curl -fsS --max-time 5 "$PANEL/api/status" -o /tmp/.zb_status.json 2>/dev/null; then
  bad "面板不可达。三种情况："
  say "    a) Panel 没起 → 先在电脑上启动 Panel（端口 3000）"
  say "    b) 设备 IP 变了 → PANEL=http://<设备IP>:8080 再跑一次"
  say "    c) 设备 /var/upgrade 被整块擦除（连 xwebd 也没了）→ 脚本无能为力，"
  say "       只能走 USB / 原厂升级通道。见 docs/RESTORE.md 的「无法自救的场景」"
  exit 1
fi
ok "面板在线"

say ""
say "== 3/4 设备现状 (/var/upgrade) =="
LIST="$(curl -fsS --max-time 8 "$PANEL/api/files?path=/var/upgrade" 2>/dev/null || echo '')"
has() { case "$LIST" in *"$1"*) return 0;; *) return 1;; esac; }
have_so=0; have_sh=0; have_xwebd=0
if has libsair_asr.so; then have_so=1; ok "libsair_asr.so 在位（需核 md5，脚本无法远端校验）"; else warn "libsair_asr.so 缺失 → 需要上传"; fi
if has test.sh;        then have_sh=1; ok  "test.sh 在位"; else bad "test.sh 缺失 → 需 telnet 手工重建（见下方）"; fi
if has xwebd;          then have_xwebd=1; ok "xwebd 在位"; else bad "xwebd 缺失 → 设备失联风险，见 RESTORE.md"; fi

# ---------------------------------------------------------------- 4. 部署
say ""
say "== 4/4 部署 =="
if [ "$MODE" = "check" ]; then
  say "  --check 模式：不写设备。去掉 --check 即执行恢复。"
  exit 0
fi

if [ "$have_so" = 0 ]; then
  curl -fsS --max-time 30 -X POST "$PANEL/api/upload" \
    -H "Content-Type: application/octet-stream" \
    -H "X-Filename: libsair_asr.so" \
    --data-binary "@$SO" >/dev/null && ok "已上传补丁引擎 libsair_asr.so（19300B）" || { bad "上传失败"; exit 1; }
  sleep 2
else
  ok "补丁引擎已在位，跳过上传（如需强制刷新：先删设备上该文件再跑本脚本）"
fi

if [ "$have_sh" = 1 ]; then
  say ""
  warn "test.sh 在位，但脚本不改写它 —— 原因："
  say "    Panel 的 /api/upload 走 mkstemp + rename，会把文件 mode 变成 0600，"
  say "    开机脚本丢掉可执行位。test.sh 只能用 shell 写。"
  say "    若下次开机仍无唤醒，按下面这段 telnet 重写（内容即持久化两行）："
  say ""
  sed 's/^/      /' "$SH"
else
  say ""
  bad "test.sh 缺失。不要用 /api/upload 上传（会丢可执行位）。请 telnet 进去执行："
  say "      telnet <设备IP>"
  say "      cat > /var/upgrade/test.sh <<'EOF'"
  sed 's/^/      /' "$SH"
  say "      EOF"
  say "      chmod 755 /var/upgrade/test.sh"
  say "    （telnet 也进不去 = /var/upgrade 已被整块擦除，见 RESTORE.md）"
fi

# /tmp/saveprofile.txt 是 tmpfs，重启即失效；由 test.sh 在 sair 启动前自动恢复，
# 因此不需要手工往 /tmp 塞。留档只用于「test.sh 也丢失」的重建。

if [ "$NO_REBOOT" = 1 ]; then
  say ""
  ok "已按 --no-reboot 跳过重启。手动重启后生效：$PANEL/api/reboot (POST)"
  exit 0
fi

say ""
say "重启设备（开机脚本会自行把 profile 灌进 /tmp、并让 sair 优先加载补丁 so）…"
curl -fsS --max-time 10 -X POST "$PANEL/api/reboot" >/dev/null 2>&1 || warn "重启接口无响应，可能已在重启（等 60s 再看）"
say ""
say "约 60 秒后验证："
say "  curl -s \"$PANEL/api/logs?lines=500\" | grep -E 'asr_engine_init|wakeup_init|唤醒检测已启动'"
say "  期望看到：asr_engine_init成功 / wakeup_init 返回值=0 / 唤醒检测已启动=1"
