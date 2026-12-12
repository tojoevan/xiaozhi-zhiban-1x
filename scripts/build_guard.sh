#!/bin/bash
# 本地构建脚本保护开关（skip-worktree）
#
# 背景：device/ 下 4 个构建脚本是上游文件且**已被 git 跟踪**，
#       .gitignore 对已跟踪文件无效，写 `build.sh` 通配还会误伤上游新增的构建脚本。
#       因此本机对这些脚本做的改动（工具链路径、调试开关等）改用 skip-worktree 隐藏，
#       使 `git add -A` / `git commit -a` 无法把它们带进提交。
#
# 用法：
#   ./scripts/build_guard.sh status   # 查看状态（默认动作）
#   ./scripts/build_guard.sh off      # 解除隐藏，同步上游 / pull 之前必须先执行
#   ./scripts/build_guard.sh on       # 同步完成后重新加回
#
# 注意：skip-worktree 标记存在本地 index 中，**不会随仓库同步**。
#       换机器或重新 clone 后，本机需要执行一次 `on`；而新 clone 拿到的
#       是上游原版脚本（工具链按 `../../toolchain/` 相对路径找），通常无需改动即可构建。

set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

FILES=(
  device/assistant/build.sh
  device/xwebd/build.sh
  device/xwebd/build_helper.sh
  device/xwebd/build_plugins.sh
)

is_skipped() {
  git ls-files -v -- "$1" 2>/dev/null | grep -q '^S '
}

cmd="${1:-status}"

case "$cmd" in
  status)
    printf '%-40s %s\n' "文件" "状态"
    printf '%-40s %s\n' "----------------------------------------" "----"
    for f in "${FILES[@]}"; do
      if [ ! -e "$f" ]; then
        st="文件不存在"
      elif is_skipped "$f"; then
        st="已隐藏（本地改动不会被提交）"
      else
        st="正常跟踪（本地改动能被提交！）"
      fi
      printf '%-40s %s\n' "$f" "$st"
    done
    ;;

  off)
    echo "解除 skip-worktree —— 供 pull / merge 上游使用"
    git update-index --no-skip-worktree "${FILES[@]}" || exit 1
    dirty="$(git status --porcelain -- "${FILES[@]}")"
    if [ -n "$dirty" ]; then
      echo
      echo "⚠️  以下文件存在本地未提交改动，同步完成后请决定保留或丢弃："
      echo "$dirty" | sed 's/^/     /'
      echo "    丢弃：git checkout -- <文件>"
    fi
    echo
    echo "现在可以同步上游了。完成后执行：$0 on"
    ;;

  on)
    echo "恢复 skip-worktree —— 本地改动重新进入隐藏状态"
    git update-index --skip-worktree "${FILES[@]}" || exit 1
    echo "完成。核对：$0 status"
    ;;

  *)
    echo "用法: $0 [status|on|off]" >&2
    exit 2
    ;;
esac
