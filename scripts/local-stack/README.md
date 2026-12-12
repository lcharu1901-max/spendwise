# Local Supabase-compatible stack (no Docker)

**Development and testing only.** The normal local setup is `npx supabase start` (needs Docker).
This folder runs the same core services from their official release binaries, for machines or cloud
sandboxes without Docker:

| Service | Port | What it is |
|---|---|---|
| Postgres 16 | 54322 | database (system `postgresql-16` package) |
| PostgREST v12 | 54330 | the API Supabase serves at `/rest/v1` |
| Supabase Auth (GoTrue) | 54340 | the auth server Supabase serves at `/auth/v1` |
| Gateway | 54321 | routes `/rest/v1` and `/auth/v1` like a Supabase project URL |

```bash
sudo apt-get install -y postgresql-16     # once
bash scripts/local-stack/start.sh         # downloads binaries on first run, applies migrations
cat .local-stack/env                      # URL + keys to put in .env.local
bash scripts/local-stack/stop.sh
```

Email sign-in is auto-confirmed and no email is sent. Keys are generated per stack and stored in
`.local-stack/` (git-ignored). Not for production.
