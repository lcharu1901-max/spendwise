#!/usr/bin/env bash
# Start a local Supabase-compatible stack (Postgres + PostgREST + GoTrue + gateway). Dev/test only.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
STATE="$ROOT/.local-stack"
BIN="$STATE/bin"
PGBIN="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"
PGDATA="$STATE/pgdata"
PGPORT=54322
mkdir -p "$BIN" "$STATE/logs"

# --- binaries -----------------------------------------------------------------
if [ ! -x "$BIN/postgrest" ]; then
  curl -fsSL https://github.com/PostgREST/postgrest/releases/download/v12.2.12/postgrest-v12.2.12-linux-static-x86-64.tar.xz | tar -xJ -C "$BIN"
fi
if [ ! -x "$BIN/auth" ]; then
  curl -fsSL https://github.com/supabase/auth/releases/download/v2.177.0/auth-v2.177.0-x86.tar.gz | tar -xz -C "$BIN"
fi

# --- secrets (generated once per stack) ---------------------------------------
if [ ! -f "$STATE/jwt_secret" ]; then
  head -c 48 /dev/urandom | base64 | tr -d '\n/+=' | head -c 64 > "$STATE/jwt_secret"
  head -c 24 /dev/urandom | base64 | tr -d '\n/+=' > "$STATE/db_password"
fi
JWT_SECRET="$(cat "$STATE/jwt_secret")"
DB_PASSWORD="$(cat "$STATE/db_password")"

# --- postgres -------------------------------------------------------------------
as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
if [ ! -d "$PGDATA" ]; then
  mkdir -p "$PGDATA"; [ "$(id -u)" = 0 ] && chown -R postgres "$STATE"
  as_pg "$PGBIN/initdb -D '$PGDATA' -U postgres --auth=trust -E UTF8 >/dev/null"
  FRESH=1
else
  FRESH=0
  [ "$(id -u)" = 0 ] && chown -R postgres "$STATE"
fi
if ! as_pg "$PGBIN/pg_ctl -D '$PGDATA' status >/dev/null"; then
  as_pg "$PGBIN/pg_ctl -D '$PGDATA' -o '-p $PGPORT -k /tmp' -l '$STATE/logs/postgres.log' -w start >/dev/null"
fi
PSQL="psql -h /tmp -p $PGPORT -U postgres -v ON_ERROR_STOP=1 -q"

if [ "$FRESH" = 1 ]; then
  $PSQL -d postgres <<SQL
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login noinherit password '$DB_PASSWORD';
-- Like Supabase: GoTrue runs as its own role whose search_path is the auth schema.
create role supabase_auth_admin login superuser;
alter role supabase_auth_admin set search_path = auth;
grant anon, authenticated, service_role to authenticator;
create database spendwise;
SQL
  $PSQL -d spendwise <<SQL
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
SQL
fi

DB_URL="postgres://supabase_auth_admin@localhost:$PGPORT/spendwise?sslmode=disable&host=/tmp"
# GoTrue owns the auth schema and its migrations (idempotent).
$PSQL -d spendwise -c "create schema if not exists auth authorization supabase_auth_admin;"
( cd "$BIN" && GOTRUE_DB_DRIVER=postgres DATABASE_URL="$DB_URL" GOTRUE_DB_DATABASE_URL="$DB_URL" \
  GOTRUE_JWT_SECRET="$JWT_SECRET" API_EXTERNAL_URL=http://localhost:54321/auth/v1 GOTRUE_SITE_URL=http://localhost:3000 \
  ./auth migrate >"$STATE/logs/auth-migrate.log" 2>&1 )
$PSQL -d spendwise -c "grant usage on schema auth to anon, authenticated, service_role; grant execute on all functions in schema auth to anon, authenticated, service_role;"

# App migrations, tracked so each runs once.
$PSQL -d spendwise -c "create table if not exists public._local_migrations (name text primary key, applied_at timestamptz default now()); revoke all on public._local_migrations from anon, authenticated;"
for f in "$ROOT"/supabase/migrations/*.sql; do
  name="$(basename "$f")"
  if [ -z "$($PSQL -d spendwise -tAc "select 1 from public._local_migrations where name = '$name'")" ]; then
    echo "applying $name"
    $PSQL -d spendwise -1 -f "$f"
    $PSQL -d spendwise -c "insert into public._local_migrations (name) values ('$name')"
  fi
done

# --- services -------------------------------------------------------------------
start_bg() { local name="$1"; shift; nohup "$@" >"$STATE/logs/$name.log" 2>&1 & echo $! >"$STATE/$name.pid"; }

PGRST_DB_URI="postgres://authenticator:$DB_PASSWORD@localhost:$PGPORT/spendwise?host=/tmp" \
PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$JWT_SECRET" PGRST_SERVER_PORT=54330 \
PGRST_DB_MAX_ROWS=1000 start_bg postgrest "$BIN/postgrest"

GOTRUE_DB_DRIVER=postgres DATABASE_URL="$DB_URL" GOTRUE_DB_DATABASE_URL="$DB_URL" \
GOTRUE_JWT_SECRET="$JWT_SECRET" GOTRUE_JWT_EXP=3600 GOTRUE_JWT_AUD=authenticated GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated \
GOTRUE_JWT_ADMIN_ROLES=service_role API_EXTERNAL_URL=http://localhost:54321/auth/v1 \
GOTRUE_SITE_URL=http://localhost:3000 GOTRUE_URI_ALLOW_LIST="http://localhost:3000/**" \
GOTRUE_API_HOST=127.0.0.1 PORT=54340 GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=true \
GOTRUE_DISABLE_SIGNUP=false GOTRUE_RATE_LIMIT_EMAIL_SENT=1000 GOTRUE_LOG_LEVEL=warn \
start_bg auth "$BIN/auth" serve

node "$ROOT/scripts/local-stack/keys.mjs" "$JWT_SECRET" > "$STATE/env"
start_bg gateway node "$ROOT/scripts/local-stack/gateway.mjs"

for i in $(seq 1 40); do
  if curl -fs http://localhost:54321/auth/v1/health >/dev/null 2>&1 && curl -fs http://localhost:54321/rest/v1/ >/dev/null 2>&1; then
    echo "local stack ready at http://localhost:54321 — env in .local-stack/env"; exit 0
  fi
  sleep 0.5
done
echo "stack failed to start; see .local-stack/logs" >&2; exit 1
