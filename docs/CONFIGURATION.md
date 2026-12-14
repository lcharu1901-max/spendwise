# Configuration guide

Everything SpendWise needs from outside services, and how to set it up.

## Environment variables

Copy `.env.example` → `.env.local` (never commit it). On Vercel, set the same keys under
**Project → Settings → Environment Variables**.

| Variable | Required | Exposed to browser | Where to get it |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | yes | Supabase → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | yes | yes (safe: RLS-limited) | Supabase → Project Settings → API Keys → *Publishable key* (`sb_publishable_…`) |
| `SUPABASE_SECRET_KEY` | yes | **never** | Supabase → API Keys → *Secret key* (`sb_secret_…`). Bypasses RLS |
| `NEXT_PUBLIC_APP_URL` | yes | yes | `http://localhost:3000` locally; your Vercel URL in production |
| `GOOGLE_CLIENT_ID` | Gmail only | no | Google Cloud → APIs & Services → Credentials |
| `GOOGLE_CLIENT_SECRET` | Gmail only | **never** | same |
| `TOKEN_ENCRYPTION_KEY` | Gmail only | **never** | `openssl rand -base64 32` |
| `TOKEN_ENCRYPTION_KEY_PREVIOUS` | rotation only | **never** | the old key, while re-encrypting |
| `CRON_SECRET` | Gmail auto-sync | **never** | `openssl rand -hex 32`. Vercel sends it as `Authorization: Bearer …` to cron routes |

| `SPENDWISE_ENABLE_PREVIEW` | no | no | `true` only for demo deployments. Enables `/preview` (labelled sample data) in production builds |

Visit `/setup` in the running app to see which variables are present (values are never shown).

## Supabase

1. Create a project at supabase.com (region close to you, e.g. Mumbai `ap-south-1`).
2. Install the CLI: `npm i -D supabase` (or `brew install supabase/tap/supabase`).
3. `npx supabase login && npx supabase init` (keeps the existing `supabase/migrations`), then
   `npx supabase link --project-ref <ref>` and `npx supabase db push` to apply migrations.
4. **Auth → Providers**: enable Email (magic link) and, optionally, Google sign-in.
   *Google sign-in for the app is separate from the Gmail connection.*
5. **Auth → URL Configuration**: Site URL = `NEXT_PUBLIC_APP_URL`; add redirect URL
   `<APP_URL>/auth/callback`.
6. Generate types after each migration:
   `npx supabase gen types typescript --linked > src/types/database.ts`.

Local alternative: `npx supabase start` (Docker) gives a local stack; use the printed URL/keys.
Without Docker: `npm run stack:start` runs Postgres, PostgREST and Supabase Auth from release binaries
(`scripts/local-stack/README.md`), applies `supabase/migrations`, and writes URL + keys to `.local-stack/env`.

Migrations so far: `…0001_initial_schema` (tables, RLS, triggers), `…0002_transactions_management`
(refund integrity, filter/summary functions, merchant merge), `…0003_statement_import` (atomic,
idempotent CSV import and undo). Apply them in order with `npx supabase db push`.

Server Actions accept bodies up to 3 MB (`next.config.ts`) for statement uploads (2 MB file limit).

## Google Cloud (Gmail integration)

Your own Gmail access inside Claude or other assistants does **not** grant the deployed app any access.
The app needs its own OAuth client:

1. console.cloud.google.com → create project "SpendWise".
2. **APIs & Services → Library** → enable **Gmail API**.
3. **OAuth consent screen** (Google Auth Platform): User type *External*; app name, support email.
   **Data access / scopes**: add `openid`, `.../auth/userinfo.email`, `.../auth/gmail.readonly`.
4. **Audience**: add your Google account as a *test user*.
5. **Clients → Create client → Web application**:
   - Authorized JavaScript origin: `<APP_URL>`
   - Authorized redirect URI: `<APP_URL>/api/gmail/oauth/callback`
   - Add both the localhost and the production URL.
6. Copy client id/secret into the env, plus `TOKEN_ENCRYPTION_KEY` (`openssl rand -base64 32`) and `CRON_SECRET`.
7. In the app: **Settings → Gmail → Connect Gmail**. The first sync reads the last 90 days in the background;
   **Sync now** continues it (each run is time-boxed and resumes where it stopped).

Important constraints (from Google's policies; check the current docs before going public):
- `gmail.readonly` is a **restricted** scope. For personal use you can stay unverified; you will see an
  "unverified app" warning and the app is capped at 100 users. Making it public requires Google
  verification including a third-party security assessment.
- While the consent screen's publishing status is **Testing**, refresh tokens **expire after 7 days**,
  so background sync stops weekly and the app will ask you to reconnect. Switching the status to
  **In production** (still unverified, for your own use) avoids this.

## Vercel

1. Import the repo; framework preset Next.js; set the env vars above for Production and Preview.
2. Background sync uses Vercel Cron (`vercel.json`): daily at 02:17 UTC, which works on every plan
   (Hobby allows at most one run a day). On Pro you can change the schedule to e.g. `17 */3 * * *`. For more frequent syncing use Pro, or call
   `/api/cron/gmail-sync` from Supabase `pg_cron` + `pg_net` with the same bearer secret.
   The manual **Sync now** button works on any plan.

## Deployment checklist (production)

1. **Supabase project**: `supabase link --project-ref <ref>` then `npx supabase db push` (applies all
   migrations, including RLS and the rate limiter). In Auth → URL configuration set the Site URL to your
   Vercel URL and add `https://<your-domain>/auth/callback` to the redirect allow-list. Enable the Google
   provider if you want "Continue with Google" sign-in. Configure custom SMTP for magic links (the built-in
   sender is heavily rate limited).
2. **Vercel env vars** (Production + Preview): every row in the table above. Generate
   `TOKEN_ENCRYPTION_KEY` and `CRON_SECRET` fresh for production; never reuse local values.
   `NEXT_PUBLIC_APP_URL` must be the exact production origin (used for OAuth and magic-link redirects).
3. **Google Cloud**: add `https://<your-domain>/api/gmail/oauth/callback` as an authorised redirect URI.
   While the OAuth consent screen is in *Testing*, only listed test users can connect Gmail; publishing
   an app with the `gmail.readonly` scope requires Google's verification.
4. **Deploy**, then sign in, open Settings → Gmail → Connect, and run **Sync now** once.
5. **Smoke test**: `E2E_BASE_URL` points the test at any deployment, but it signs in with the local demo
   user, so run `npm run test:e2e` against the local stack before deploying.

### Security controls in place

- Security headers on every response (`next.config.ts`): CSP, HSTS, `X-Frame-Options: DENY`,
  `nosniff`, strict referrer policy, restrictive Permissions-Policy, COOP; `X-Powered-By` removed.
- Rate limits (`src/server/security/rate-limit.ts`, Postgres-backed so they hold across serverless
  instances): magic links 5/hour per email and 30/hour per IP, Google sign-in starts 20/hour per IP,
  Gmail connect 10/hour, manual Gmail sync once a minute, CSV preview 60/hour, CSV import 20/hour,
  export 10 per 10 minutes. The limiter fails open if its table is unavailable (auth and RLS still apply).
- Supabase Auth applies its own limits too; with server-side sign-in they see the server's IP, which is
  why the app keeps per-email limits of its own.

## Client sign-in (password accounts)

The sign-in page offers **Password** (default) and **Email link**. Clients click *Create an account*,
choose a password (8+ characters) and are signed in straight away, with no email sent, as long as
Supabase → Authentication → Sign In / Providers → Email → **Confirm email** is **off**. Turn it on only
after configuring custom SMTP (e.g. Resend with your own domain); then new accounts get a confirmation
email first. "Forgot password?" always sends an email, so it needs working email delivery.

- `NEXT_PUBLIC_GOOGLE_SIGNIN=true` shows "Continue with Google" (enable the Google provider in Supabase first).
- `NEXT_PUBLIC_CONTACT_EMAIL` is shown on `/privacy` for data-deletion requests.
- Public pages: `/privacy`, `/terms`.
