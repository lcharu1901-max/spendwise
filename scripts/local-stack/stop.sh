#!/usr/bin/env bash
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; STATE="$ROOT/.local-stack"
for s in gateway auth postgrest; do [ -f "$STATE/$s.pid" ] && kill "$(cat "$STATE/$s.pid")" 2>/dev/null; rm -f "$STATE/$s.pid"; done
# Also stop strays whose pid file was lost or overwritten (only processes started from this stack's own files).
pkill -f "^$STATE/bin/(auth|postgrest)( |$)" 2>/dev/null
pkill -f "node $ROOT/scripts/local-stack/gateway.mjs" 2>/dev/null
sleep 0.5
PGBIN="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"
if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$PGBIN/pg_ctl -D '$STATE/pgdata' -m fast stop" >/dev/null 2>&1
else "$PGBIN/pg_ctl" -D "$STATE/pgdata" -m fast stop >/dev/null 2>&1; fi
echo "local stack stopped"
