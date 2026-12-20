#!/usr/bin/env bash
set -euo pipefail

DB="${DATABASE_PATH:-/data/tally.db}"
mkdir -p "$(dirname "$DB")"

# If the disk disappeared or the seed cannot write the catalogue, fail the
# container instead of serving a healthy API with merchants: 0.
if [ ! -f "$DB" ]; then
  echo "[tally] first boot: seeding $DB"
  seeded=0
  for attempt in 1 2 3 4 5; do
    if pnpm seed; then
      seeded=1
      break
    fi
    echo "[tally] seed attempt $attempt failed; retrying in 3s"
    sleep 3
  done
  if [ "$seeded" != "1" ]; then
    echo "[tally] FATAL: seed failed 5 times; refusing to start an empty catalogue" >&2
    exit 1
  fi
else
  echo "[tally] database present: $DB"
fi

echo "[tally] starting api :${API_PORT:-4000}, web :3000, depot :3001, proxy :${PORT:-8080}"
# On a small box cap each Next process so the stack is not pushed into OOM.
# 0 = leave Node defaults.
HEAP="${TALLY_NODE_HEAP_MB:-${TAB_NODE_HEAP_MB:-0}}"
if [ "$HEAP" -gt 0 ] 2>/dev/null; then
  export NODE_OPTIONS="--max-old-space-size=${HEAP}"
  echo "[tally] node heap capped at ${HEAP} MB"
fi

# Render sends SIGTERM to PID 1; forward it so the API can close SQLite and SSE.
cleanup() {
  echo "[tally] stopping children"
  kill -TERM $(jobs -p) 2>/dev/null || true
  wait || true
}
trap cleanup TERM INT

pnpm --filter @tally/api start &
pnpm --filter @tally/web start &
if [ "${TALLY_ENABLE_DEPOT:-${TAB_ENABLE_DEPOT:-1}}" = "1" ]; then
  pnpm --filter @tally/depot start &
fi
node /app/docker/proxy.mjs &

# If any process exits, take the container down so the platform restarts it.
wait -n
