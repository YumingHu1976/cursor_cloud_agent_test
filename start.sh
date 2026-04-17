#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_FILE="${ROOT_DIR}/.story-forge.pid"
LOG_DIR="${ROOT_DIR}/logs"
LOG_FILE="${LOG_DIR}/server.log"

mkdir -p "${LOG_DIR}"

if [[ -f "${PID_FILE}" ]]; then
  PID="$(cat "${PID_FILE}" 2>/dev/null || true)"
  if [[ -n "${PID}" ]] && kill -0 "${PID}" 2>/dev/null; then
    echo "Story Forge server already running (pid=${PID})."
    exit 0
  fi
  rm -f "${PID_FILE}"
fi

cd "${ROOT_DIR}"

echo "Starting Story Forge server..."
nohup npm run dev:server >>"${LOG_FILE}" 2>&1 &
PID="$!"
echo "${PID}" > "${PID_FILE}"

echo "Started (pid=${PID}). Logs: ${LOG_FILE}"
#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if [[ ! -f "package.json" ]]; then
  echo "[error] package.json not found in $ROOT_DIR" >&2
  exit 1
fi

if [[ ! -f "package-lock.json" ]]; then
  echo "[error] package-lock.json not found. This repo uses npm; lockfile is required." >&2
  exit 1
fi

mkdir -p logs .data

SERVER_PORT="${STORYFORGE_SERVER_PORT:-8787}"
PID_FILE="logs/story-forge-lab.pid"
OUT_LOG="logs/story-forge-lab.out.log"

is_running() {
  local pid="$1"
  [[ -n "$pid" ]] && kill -0 "$pid" >/dev/null 2>&1
}

echo "[info] Stopping old processes (if any)..."
./stop.sh >/dev/null 2>&1 || true

echo "[info] Installing deps (npm ci)..."
npm ci

echo "[info] Building (npm run build)..."
npm run build

echo "[info] Starting server (node server/index.mjs) in background..."
echo "[info] Logs: $OUT_LOG"

# server/index.mjs loads .env and .env.local via dotenv (override=false),
# secrets stay server-side.
nohup env STORYFORGE_SERVER_PORT="$SERVER_PORT" \
  node server/index.mjs \
  >>"$OUT_LOG" 2>&1 &

PID="$!"
echo "$PID" >"$PID_FILE"

sleep 0.5
if ! is_running "$PID"; then
  echo "[error] Server failed to start. See log: $OUT_LOG" >&2
  exit 1
fi

echo ""
echo "=============================="
echo "[ok] story-forge-lab started"
echo "=============================="
echo "Package manager : npm"
echo "Install command : npm ci"
echo "Build command   : npm run build"
echo "Start command   : node server/index.mjs"
echo "Port            : $SERVER_PORT"
echo "Access          : http://<SERVER_IP>:$SERVER_PORT"
echo "Log file        : $OUT_LOG"
echo "PID file        : $PID_FILE"
echo ""
echo "Tail log        : tail -f $OUT_LOG"
echo "Check process   : ps -p $(cat "$PID_FILE") -o pid,cmd"
echo "Check port      : ss -lntp | grep \":$SERVER_PORT\" || true"
echo "Stop            : ./stop.sh"

