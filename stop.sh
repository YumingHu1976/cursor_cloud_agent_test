#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

PID_FILE="logs/story-forge-lab.pid"
SERVER_PORT="${STORYFORGE_SERVER_PORT:-${PORT:-8787}}"

has_cmd() { command -v "$1" >/dev/null 2>&1; }

is_running() {
  local pid="$1"
  [[ -n "$pid" ]] && kill -0 "$pid" >/dev/null 2>&1
}

kill_graceful() {
  local pid="$1"
  local name="${2:-process}"
  if ! is_running "$pid"; then
    return 1
  fi
  echo "[info] Stopping $name (pid=$pid)..."
  kill -TERM "$pid" >/dev/null 2>&1 || true
  for _ in {1..50}; do
    if ! is_running "$pid"; then
      echo "[ok] Stopped (pid=$pid)."
      return 0
    fi
    sleep 0.2
  done
  echo "[warn] Graceful stop timed out; force killing (pid=$pid)..."
  kill -KILL "$pid" >/dev/null 2>&1 || true
  echo "[ok] Killed (pid=$pid)."
  return 0
}

find_pids_by_port() {
  local port="$1"
  if has_cmd lsof; then
    lsof -nP -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null || true
    return 0
  fi
  if has_cmd ss; then
    # 示例行：LISTEN ... users:(("node",pid=1234,fd=20))
    ss -lntp 2>/dev/null | grep -E "[[:space:]]:$port[[:space:]]" | sed -n 's/.*pid=\([0-9]\+\).*/\1/p' | sort -u
    return 0
  fi
  return 0
}

stopped_any=false

# 1) 优先按 PID 文件停止
if [[ -f "$PID_FILE" ]]; then
  PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  PID="$(echo "${PID}" | tr -d '[:space:]')"
  if [[ -n "$PID" ]] && [[ "$PID" =~ ^[0-9]+$ ]] && is_running "$PID"; then
    kill_graceful "$PID" "story-forge-lab"
    stopped_any=true
  else
    echo "[warn] PID 文件无效或进程不存在：$PID_FILE (pid=${PID:-"(empty)"})"
  fi
  rm -f "$PID_FILE" || true
fi

# 2) 若 PID 文件无效/不存在，则按端口查找并停止
if [[ "$stopped_any" != "true" ]]; then
  PIDS="$(find_pids_by_port "$SERVER_PORT" || true)"
  if [[ -n "${PIDS}" ]]; then
    while IFS= read -r p; do
      [[ -n "$p" ]] || continue
      if [[ "$p" =~ ^[0-9]+$ ]]; then
        kill_graceful "$p" "port:$SERVER_PORT listener"
        stopped_any=true
      fi
    done <<<"$PIDS"
  fi
fi

if [[ "$stopped_any" == "true" ]]; then
  exit 0
fi

echo "[info] No running process found (pid file and port :$SERVER_PORT)."
exit 0

