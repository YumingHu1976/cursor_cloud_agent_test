#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

PID_FILE="logs/story-forge-lab.pid"

if [[ ! -f "$PID_FILE" ]]; then
  echo "[info] No PID file ($PID_FILE). Nothing to stop."
  exit 0
fi

PID="$(cat "$PID_FILE" || true)"
if [[ -z "$PID" ]]; then
  echo "[warn] PID file empty. Removing: $PID_FILE"
  rm -f "$PID_FILE"
  exit 0
fi

if kill -0 "$PID" >/dev/null 2>&1; then
  echo "[info] Stopping pid=$PID ..."
  kill "$PID" >/dev/null 2>&1 || true
  sleep 0.6
  if kill -0 "$PID" >/dev/null 2>&1; then
    echo "[warn] Still running. Force killing pid=$PID"
    kill -9 "$PID" >/dev/null 2>&1 || true
  fi
else
  echo "[info] Process pid=$PID not running."
fi

rm -f "$PID_FILE"

echo "[ok] Stopped."

