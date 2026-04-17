#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

PID_FILE="logs/story-forge-lab.pid"
OUT_LOG="logs/story-forge-lab.out.log"

mkdir -p logs .data

SERVER_PORT="${STORYFORGE_SERVER_PORT:-${PORT:-8787}}"
SERVER_HOST="${STORYFORGE_SERVER_HOST:-${HOST:-0.0.0.0}}"

is_running() {
  local pid="$1"
  [[ -n "$pid" ]] && kill -0 "$pid" >/dev/null 2>&1
}

has_cmd() { command -v "$1" >/dev/null 2>&1; }

port_is_listening() {
  local port="$1"
  if has_cmd lsof; then
    lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1
    return $?
  fi
  if has_cmd ss; then
    ss -lntp 2>/dev/null | grep -qE "[[:space:]]:$port[[:space:]]"
    return $?
  fi
  return 0
}

echo "[info] Stopping old processes (if any)..."
./stop.sh >/dev/null 2>&1 || true

if [[ ! -f "package.json" ]]; then
  echo "[error] package.json not found in $ROOT_DIR" >&2
  exit 1
fi
if [[ ! -f "package-lock.json" ]]; then
  echo "[error] package-lock.json not found. This repo uses npm; lockfile is required." >&2
  exit 1
fi

echo "[info] Installing deps (npm ci)..."
npm ci

echo "[info] Building (npm run build)..."
npm run build

echo "[info] Starting server (node server/index.mjs) in background..."
echo "[info] Host: $SERVER_HOST  Port: $SERVER_PORT"
echo "[info] Logs: $OUT_LOG"
echo "[info] PID : $PID_FILE"

nohup env STORYFORGE_SERVER_PORT="$SERVER_PORT" STORYFORGE_SERVER_HOST="$SERVER_HOST" \
  node server/index.mjs \
  >>"$OUT_LOG" 2>&1 &

PID="$!"
echo "$PID" >"$PID_FILE"

# 1) 进程存活检查
sleep 0.5
if ! is_running "$PID"; then
  echo "[error] Server failed to start (pid=$PID). See log: $OUT_LOG" >&2
  exit 1
fi

# 2) 端口绑定检查（等待最多 5s）
for _ in {1..25}; do
  if port_is_listening "$SERVER_PORT"; then
    echo "[ok] story-forge-lab started (pid=$PID) listening on :$SERVER_PORT"
    exit 0
  fi
  sleep 0.2
done

echo "[error] Server started but port not bound within timeout: :$SERVER_PORT" >&2
echo "[error] See log: $OUT_LOG" >&2
exit 1

