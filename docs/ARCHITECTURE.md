# SpendWise — Architecture

Personal expense intelligence. **Expense-only**: there is no income, salary, balance or
income-based savings rate anywhere in the product, schema or calculations.

## 1. Requirements summary

| Area | Must do | Explicitly must NOT do |
|---|---|---|
| Dashboard | This/last month, this/last week, daily average, budget utilisation, MoM & WoW %, recent txns, top 5 platforms, category breakdown, 6-month trend; filters: this week, this month, last month, last 3 months, custom | Show income, balance, income-vs-expense |
| Platforms | Per-merchant totals, count, average, share %, MoM, trends; merchant normalisation | Conflate merchant, category and payment method |
| Analytics | Weekly (Mon–Sun) and monthly trackers, budget vs actual, 6-month history | — |
| Comparison | Week/month/custom; absolute & %; category & platform deltas; daily-average deltas | Compare a partial period with a full one; divide by zero; present partial data as final |
| Trend | Improving / Worsening / Stable from last 4 complete weeks, with explanation | Judge on raw totals of unequal-length periods |
| Budgets | Monthly overall + per-category, alerts at 70/85/100%, history | — |
| Insights | Rule-based; actionable; savings calculator labelled *potential* | Use an LLM to compute numbers; call potential savings "saved" |
| Subscriptions | Detect recurring charges; next expected; monthly/annual cost; manual edits; cancellation status | Claim a subscription is "unused" without usage data |
| Transactions | CRUD, search/filter, categories, merchants, CSV import, dedupe, refunds/reversals, history | Floating-point money |
| Gmail | Own OAuth app, read-only scope, auto + manual sync, incremental, review queue, revocation | Count order + payment + bank alert as 3 expenses; store full email bodies; treat every money-mentioning email as an expense |

## 2. System overview

```
Browser (React 19, RSC)                     Vercel (Next.js 16, Node runtime)                  Supabase
┌─────────────────────┐   HTTPS   ┌───────────────────────────────────────┐   PostgREST   ┌──────────────┐
│ Client components   │──────────▶│ proxy.ts  – session refresh, auth gate│──────────────▶│ Postgres 15+ │
│ (charts, forms)     │           │ Server Components – read via RLS      │   (user JWT)  │  + RLS       │
│ publishable key only│           │ Server Actions    – validated writes  │               │              │
└─────────────────────┘           │ Route handlers    – OAuth, cron, CSV  │──────────────▶│ (secret key, │
                                  │ lib/analytics     – pure calculations │  admin client │  server only)│
                                  │ lib/gmail         – fetch/parse/dedupe│               └──────────────┘
                                  └───────────────┬───────────────────────┘
                                                  │ OAuth 2.0 + Gmail API (read-only)
                                                  ▼
                                            Google APIs
```

**Trust boundaries**
- The browser only ever holds the Supabase *publishable* key and the user's session cookie. Every
  query it can make is filtered by RLS.
- The Supabase *secret* key, Google client secret, token-encryption key and cron secret exist only in
  server code (`import "server-only"` makes accidental client imports a build error).
- The admin (RLS-bypassing) client is used only for system-managed tables (Gmail tokens, sync history,
  review-queue inserts) and always with an explicit, already-authenticated `user_id`.

## 3. Folder structure

```
src/
  app/                      Next.js routes (App Router)
    (app)/                  authenticated shell: sidebar + pages (Phase 2+)
      page.tsx              Overview
      transactions/ platforms/ analytics/ compare/ budgets/
      subscriptions/ insights/ goals/ settings/
    login/  auth/callback/  setup/
    api/
      gmail/oauth/{start,callback}/   Gmail OAuth (Phase 6)
      gmail/sync/                     manual "Sync now" (Phase 6)
      cron/gmail-sync/                scheduled sync, CRON_SECRET protected (Phase 6)
      export/                         CSV export
  components/
    ui/                     shadcn-style primitives (owned source)
    charts/                 Recharts wrappers with shared theme
    layout/                 sidebar, header, page scaffolding
    <feature>/              feature components (transactions/, budgets/, ...)
  lib/
    money.ts                paise parsing/formatting/allocation       ✅ Phase 1
    time/periods.ts         timezone-aware ranges, elapsed comparisons ✅ Phase 1
    crypto/tokens.ts        AES-256-GCM token encryption               ✅ Phase 1
    env/                    validated env (server vs public split)     ✅ Phase 1
    supabase/               browser / server / admin / proxy clients   ✅ Phase 1
    analytics/              summary, overview view model, URL filters  ✅ Phase 2
                            compare, periodic, platforms, estimate     ✅ Phase 4
                            trend classifier                           ✅ Phase 5
    insights/               rule-based insights + savings calculator   ✅ Phase 5
    budgets/                effective budgets, status, suggestions      ✅ Phase 5
    merchants/              normalisation rules + alias matching       ✅ Phase 3
    transactions/           validation schemas, dedupe, list filters   ✅ Phase 3
    import/                 CSV parsing (csv.ts) + import planning     ✅ Phase 3
    gmail/                  MIME decode, classify/extract, matching    ✅ Phase 6
    subscriptions/          recurrence detection                                
  server/                   data-access layer (queries + actions), server-only
  types/database.ts         generated Supabase types
supabase/
  migrations/               ordered SQL migrations                     ✅ Phase 1
  tests/                    PGlite schema + RLS tests                  ✅ Phase 1
docs/                       architecture, configuration
```

## 4. Data model

See `supabase/migrations/20261212000001_initial_schema.sql` (the source of truth, heavily commented).

```
users 1─┬─* categories ◀──┐
        ├─* merchants ────┤ default_category
        │     └─* merchant_aliases
        ├─* payment_methods
        ├─* transactions ─┬─▶ category / merchant / payment_method / subscription
        │      │          ├─▶ refund_of (self)          ┌ order_confirmation
        │      ├─* transaction_sources (evidence) ──────┼ payment_confirmation
        │      └─* transaction_events (audit)           └ bank_debit ...
        ├─* budgets (month, category|NULL=overall)
        ├─* alerts (idempotent by dedupe_key)
        ├─* subscriptions
        ├─* savings_goals ─* savings_goal_contributions
        ├─1 gmail_connections ─* gmail_sync_history
        ├─* gmail_processed_messages (idempotency ledger)
        ├─* transaction_review_queue
        └─* import_batches
```

Key decisions:

1. **Money = `bigint` paise.** Positive only; direction is carried by `kind`. The DB rejects non-integer
   text input; the app (`paiseSchema`) additionally rejects non-integers because Postgres silently rounds
   numeric *literals* into bigint.
2. **Composite foreign keys `(id, user_id)`** on every child→parent reference. RLS does not apply to FK
   checks, so without this a user could attach another user's category id to their own transaction.
3. **Evidence model.** A purchase is one `transactions` row; every email or CSV row that describes it is a
   `transaction_sources` row (unique per `(user, source, external_id)`). This is how "order confirmation +
   payment notification + bank debit = one expense" is enforced, and it makes all imports idempotent.
4. **Status vs kind.** `kind ∈ {expense, refund, reversal}`, `status ∈ {completed, pending, failed, cancelled}`.
   Only `completed` rows count. Pending/failed rows are kept for audit and can be promoted later.
5. **Token columns are column-privileged away** from the `authenticated` role, so even the owner's browser
   session cannot select ciphertext. Tokens are encrypted with AES-256-GCM using the user id as AAD.
6. **Audit trail** — `transaction_events` is written by trigger and is read-only to users.
7. **Concurrency** — a partial unique index guarantees one running Gmail sync per connection.

## 5. Calculation semantics (financial accuracy)

These definitions are used by every screen. They will be implemented once, in `lib/analytics`, and
unit-tested.

| Term | Definition |
|---|---|
| Counted transaction | `status = 'completed' AND NOT is_excluded` |
| **Gross spend** | Σ amount of counted `expense` rows with `occurred_at ∈ [start, end)` |
| **Refunds** | Σ amount of counted `refund` + `reversal` rows in the same window (cash basis: dated when the money came back) |
| **Net spend** | Gross spend − refunds. This is the headline number; gross and refunds are always shown alongside |
| Local day | `occurred_at` converted to the user's IANA timezone (`users.timezone`) |
| Daily average | Net spend ÷ elapsed local days in the window (partial current day counted by elapsed fraction for comparisons; whole days for display averages) |
| % change | `(current − previous) / previous × 100`; **undefined (shown as "New") when previous = 0** |
| Budget utilisation | Net spend in month ÷ budget amount (category budgets use that category's net spend) |

**Equivalent elapsed periods** (`lib/time/periods.ts`, tested):
- *This week* on Thursday 18:00 compares Mon 00:00 → Thu 18:00 against last week's Mon 00:00 → Thu 18:00.
- *This month* on day *d* compares day 1 → *d* (same time of day) against the previous month's day 1 → *d*.
  If the previous month is shorter (30 March vs February), the previous window is all of February and the
  result is flagged `clamped`, and the UI says so.
- Any comparison whose current window is still open is flagged `isPartial` and labelled *"so far"* in the UI —
  never presented as a final result.
- Custom ranges of unequal length are compared by daily average, with totals shown for reference.

### 5.2 Budgets, alerts and insights — Phase 5

- **Budgets** (`lib/budgets/budgets.ts`, mirrored by SQL `effective_budgets`): a row applies to its month; a
  recurring row carries forward until a later row for the same category replaces it; an inactive row
  ("removed from this month on") stops it without rewriting history. Tracked on net spend.
- **Alerts**: `refresh_budget_alerts()` (security definer, pinned to `auth.uid()`) inserts at most one alert
  per budget per run — the highest crossed threshold — with `dedupe_key budget:<category|overall>:<yyyy-mm>:<pct>`,
  so re-runs and races never duplicate. Called after every transaction/import/budget change; users can only
  set `read_at`. Shown in the header bell and on the Budgets page.
- **Insights** (`lib/insights/rules.ts`): deterministic rules with minimum-evidence guards — trend, budget over
  / ahead of pace, category spike (per-day vs previous complete months), food-delivery frequency, small repeat
  purchases, unusually large expense (≥ 3× category median), weekend skew, late-night orders, short rides,
  merchant concentration. Numbers come from code only.
- **Potential savings** (`lib/insights/savings.ts`): baseline = average of complete months fully after your
  data starts; reduction by % or by fewer orders/week × average order, capped at the baseline. Always labelled
  "Potential, not actual".

### 5.1 Analytics and comparison engine — Phase 4

- **Comparison basis** (`lib/analytics/compare.ts`): when both windows cover the same number of local days the
  headline compares **totals**; otherwise (clamped months, unequal custom ranges) it compares **daily
  averages**, and the UI names the basis. Modes: this week, this month (both elapsed-equivalent), last week,
  last month (complete periods, so a 30- vs 31-day pair uses daily averages), and custom A vs B (B defaults to
  the equal-length period immediately before A; max 366 days; no future dates).
- A zero previous value gives no %: the UI says "No spend in the earlier period". Refund differences are shown
  separately. Partial windows carry a **Provisional** badge.
- **Movers** (category / merchant) are classified new / stopped / up / down / flat on the same basis.
- **Cumulative chart**: current window solid, previous window dashed, by day index; when the current period is
  partial the previous line runs the full period so the remaining gap is visible.
- **Weekly / monthly series** (`periodic.ts`): every period carries a daily average over its elapsed local
  days; period-on-period change uses that average (fair across 28–31-day months and the open period).
  Periods before the first transaction are trimmed (they are "no data yet", not ₹0 spend); averages use only
  complete periods that have data. Weekday pattern averages over the last 8 complete weeks.
- **Platforms** (`platforms.ts`): per merchant net, share, orders per week, average order, change vs the
  matching previous window (`previousWindow`), and a 6-month sparkline.
- **Month-end estimate** (`estimate.ts`): spend so far + remaining days × the trailing 28-complete-day daily
  average. Not a linear extrapolation of month-to-date (a ₹25,000 rent payment on the 1st would otherwise be
  multiplied by ~30). Shown as "Too early" until the trailing window holds ≥ 5 expenses; always labelled
  "Estimate only".

**Spending trend (last 4 complete weeks)** — `lib/analytics/trend.ts`, on the DAILY AVERAGE net spend of each
week (a week cut short by the start of your data uses its covered days). Least-squares slope relative to the
mean; Improving if ≤ −5 %/week, Worsening if ≥ +5 %/week, but only when ≥ 2 of 3 week-on-week moves agree AND
the later two weeks differ from the earlier two by ≥ 10 % in the same direction (filters alternating noise);
else Stable. Fewer than 3 weeks with data → "Not enough data". Rent, bills and education fees are excluded
(they land in one week of the month).

## 6. Merchant normalisation

Pipeline for a raw description such as `UPI/DR/412345/SWIGGY LIMITED/YESB/...`:

1. Clean: lowercase, strip UPI/NEFT/POS prefixes, reference numbers, city codes, `*`, `pvt ltd`.
2. User aliases (`merchant_aliases`, by priority; exact → prefix → contains → regex).
3. Built-in platform dictionary in code (Swiggy, Zomato, Amazon, Flipkart, Netflix, Spotify, Uber, Ola,
   Rapido, Zepto, Blinkit, BigBasket, Myntra, Nykaa, BookMyShow, IRCTC, MakeMyTrip, …) mapping
   patterns → canonical name + default category.
4. Fallback: title-cased cleaned description becomes a new merchant (user can merge later; merging
   creates an alias so the mapping sticks).

## 7. Duplicate detection

- **Hard idempotency:** `transaction_sources (user, source, external_id)` unique; CSV rows use a hash of
  (local date, time, amount, direction, normalised description, reference, occurrence number of identical
  rows in the file). Re-importing a statement skips every row already imported, even under concurrent
  imports (`import_statement_rows`, migration 3).
- **Manual entry:** the add form warns on a soft match (score ≥ 0.45) and requires "Save anyway".
- **Soft matching (cross-source):** a candidate is a likely duplicate of an existing transaction when
  amount is equal AND |Δtime| ≤ 72 h (order emails precede bank debits) AND (same reference OR same
  normalised merchant OR one side has no merchant). Score ≥ threshold → attach as evidence; ambiguous →
  review queue with `possible_duplicate_of` set; never silently create a second expense.

### 7.1 Statement (CSV) import — Phase 3

`src/lib/import/csv.ts` finds the header row under bank preamble, detects columns (date, narration,
debit/credit or amount + Dr/Cr, reference, time) and the date order (day-first unless the data proves
otherwise), and converts amounts straight to paise. `src/lib/import/plan.ts` classifies each row:

| Status | Selected by default | Meaning |
|---|---|---|
| new | yes | no match |
| refund | yes | money in that reads like a refund / reversal (kept separate from spend) |
| likely / possible duplicate | no | soft match with an existing transaction (manual, Gmail, other import) |
| transfer | no | card bill payment, own-account transfer, SIP / investment: importing would double-count or isn't spend |
| credit | no | salary, interest, other money in: never imported as income (expense-only); importable only as a refund |
| imported | locked | this exact row was imported before |

Preview is read-only. Commit re-sends the file; the server re-parses it, checks the SHA-256 matches the
preview, resolves merchants and inserts everything in one transaction through `import_statement_rows`
(security definer: users can't write `transaction_sources` directly; every row is pinned to `auth.uid()`
and composite FKs reject other users' ids). Each import is an `import_batches` row and can be undone
(`rollback_import_batch`). Excel/PDF are rejected with instructions to export CSV; files are not stored.

## 8. Gmail pipeline (Phase 6)

1. **OAuth** — the app's own Google Cloud OAuth client; scopes `openid email https://www.googleapis.com/auth/gmail.readonly`
   (the narrowest scope that can search and read message content; `gmail.metadata` cannot read bodies or
   use search queries). `access_type=offline`, `prompt=consent`, PKCE + `state` cookie.
2. **Initial sync** — `messages.list` with a sender/subject query (bank alert domains, UPI apps, receipt
   keywords) bounded by `after:` date (default 90 days), paginated in batches.
3. **Incremental sync** — the same bounded query from `last_synced_at` minus a 2-day overlap; the ledger makes
   re-reads free, and `historyId` is recorded. (Chosen over `history.list`, which returns every new email
   and expires; the query keeps reads to candidate senders/subjects.) A run cut short by its time budget
   leaves `last_synced_at` unchanged and resumes from the ledger.
4. **Per message** — skip if in `gmail_processed_messages`; fetch `format=full`; classify (bank debit, card
   alert, UPI, order confirmation, receipt, refund, failed/pending, promo/irrelevant); run an extractor;
   compute confidence; discard body from memory after extraction.
5. **Decide** — failed / OTP / promotional / statement-summary → `ignored`; refund → `refund` kind linked to
   original if found; pending → stored `pending` (not counted); otherwise dedupe → merge as evidence, auto-save
   (≥ `gmail_auto_save_threshold`), review queue (≥ `gmail_review_threshold`), or ignore.
6. **Record** — ledger row per message, counters + error list on `gmail_sync_history`, alerts on failure;
   `invalid_grant` → connection `needs_reauth`.
7. **Disconnect** — revoke at `https://oauth2.googleapis.com/revoke`, delete tokens, mark `revoked`.

**Implemented (Phase 6)**: `lib/gmail/{mime,parse,match}.ts` (pure, tested with synthetic emails),
`server/gmail/{google,tokens,sync-core,sync,status}.ts`, routes `/api/gmail/oauth/{start,callback}` and
`/api/cron/gmail-sync`, Settings → Gmail and `/transactions/review`. Matching is cross-source (a Gmail alert
attaches to a statement-imported or manual transaction) and conservative: different 12-digit UPI references
or different known merchants never merge; a second alert of the same type is penalised (two ₹250 coffees).
Unknown sender domains are capped at 0.69 confidence, so a spoofed alert can only reach review.
`npm run test:it` runs the sync against the local stack with a fake mailbox.

Stored per email: message id, sender domain, subject (≤ 300 chars, review queue only), internal date and the
extracted fields. Never the body or snippet.

**Background sync** — Vercel Cron → `/api/cron/gmail-sync` (Bearer `CRON_SECRET`) processes the stalest
connections in time-boxed batches; each run is resumable because progress is checkpointed per message.

## 9. Design system (Phase 2)

- Tokens in `src/app/globals.css` (shadcn-compatible names). Near-black / paper neutrals, one violet
  accent (`#9887ef` dark / `#6a4ce2` light, validated ≥ 3:1 against the card surfaces), reserved status
  colours. **Spend semantics:** an increase uses `danger`, a decrease `success`, always with an arrow and
  words (`components/overview/delta.tsx`).
- Charts: one hue for magnitude (ranked bars, monthly columns); colour never encodes rank. Columns ≤ 24px
  with 4px rounded tops, hairline grid, dashed reference line labelled with its value, tooltips on hover.
  The current month is a lighter step and labelled "so far".
- Shell: static sidebar (prerendered) + user slot streamed behind `<Suspense>`; slide-over nav below `lg`.
- `/preview` renders the real Overview components from labelled, deterministic sample data
  (`src/dev/preview-data.ts`) through the same `buildOverview`. It 404s in production unless
  `SPENDWISE_ENABLE_PREVIEW=true`.

## 10. Security checklist (verified in Phase 8)

- RLS on every table; tested with PGlite (`supabase/tests/schema.test.ts`).
- Composite FKs prevent cross-tenant references.
- No secret in `NEXT_PUBLIC_*`; `server-only` guards on privileged modules.
- `getClaims()` (verified JWT) on the server, never `getSession()`.
- Zod validation on every Server Action / route input.
- OAuth `state` + PKCE; tokens AES-256-GCM encrypted with key rotation support.
- Cron endpoint requires bearer secret; constant-time comparison.
- CSV import: size + row limits, formula-injection-safe export.
- Security headers (CSP, HSTS, frame denial, nosniff, referrer and permissions policies).
- Postgres-backed rate limits on sign-in links, OAuth starts, Gmail connect/sync, CSV import and export
  (`rate_limit_hit`, service_role only; tested in `supabase/tests/rate-limits.test.ts`).
- Admin (RLS-bypassing) client used only in Gmail sync/OAuth/review and the rate limiter, always with an
  explicit, already-verified `user_id`.
- End-to-end smoke test (`npm run test:e2e`): auth redirect, anonymous API refusal, cron secret, headers,
  add expense, export, goal, subscription, all pages error-free, export rate limit.

## 11. Phase plan

| Phase | Scope | Status |
|---|---|---|
| 1 | Requirements, architecture, schema + RLS, env, core libs, project setup | ✅ |
| 2 | Design system, sidebar navigation, auth pages, dashboard UI | ✅ |
| 3 | Transactions CRUD, categories, merchants + normalisation, CSV import, dedupe, refunds | ✅ |
| 4 | Weekly / monthly / platform analytics, comparison engine | ✅ |
| 5 | Budgets + alerts, spending trend, insights engine, savings calculator | ✅ |
| 6 | Gmail OAuth, extraction, background + manual sync, review queue | ✅ |
| 7 | Subscriptions, savings goals, heatmap, export | ✅ |
| 8 | Tests, security review, deployment | ✅ |

## Phase 7 notes: subscriptions, goals, heatmap, export

- **Subscriptions** (`src/lib/subscriptions/detect.ts`) are detected from ≥3 regular charges per merchant
  with a consistent interval and amount. The page shows them as suggestions; the user confirms or dismisses
  ("Not a subscription" is stored as a cancelled, unconfirmed row so it isn't suggested again). Renewal
  dates are estimated from the latest matching charge. SpendWise sees charges, not usage, so it never calls
  a subscription "unused"; an overdue one says "No charge seen since X".
- **Savings goals** (`src/lib/goals/progress.ts`, `src/server/goals.ts`) never use income. Manual goals sum
  amounts the user sets aside. Spending-reduction goals record a baseline (average net spend for the scope
  over the last 3 complete months) at creation; each later complete month contributes
  `max(0, baseline − net)`. These are measured reductions, not the potential savings shown in Insights.
- **Heatmap**: Analytics `?view=calendar`, 26 weeks, quantile shading over spending days.
- **Export**: `GET /api/export/transactions?from&to`, RLS-scoped CSV with formula-injection-safe cells.
