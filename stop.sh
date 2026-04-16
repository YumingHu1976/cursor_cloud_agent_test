#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_FILE="${ROOT_DIR}/.story-forge.pid"

if [[ ! -f "${PID_FILE}" ]]; then
  echo "No PID file found (${PID_FILE}). Nothing to stop."
  exit 0
fi

PID="$(cat "${PID_FILE}" 2>/dev/null || true)"
if [[ -z "${PID}" ]]; then
  rm -f "${PID_FILE}"
  echo "Empty PID file removed. Nothing to stop."
  exit 0
fi

if ! kill -0 "${PID}" 2>/dev/null; then
  rm -f "${PID_FILE}"
  echo "Process not running (pid=${PID}). PID file removed."
  exit 0
fi

echo "Stopping Story Forge server (pid=${PID})..."
kill -TERM "${PID}" 2>/dev/null || true

for _ in {1..30}; do
  if ! kill -0 "${PID}" 2>/dev/null; then
    rm -f "${PID_FILE}"
    echo "Stopped."
    exit 0
  fi
  sleep 0.2
done

echo "Graceful stop timed out; force killing (pid=${PID})..."
kill -KILL "${PID}" 2>/dev/null || true
rm -f "${PID_FILE}"
echo "Killed."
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

