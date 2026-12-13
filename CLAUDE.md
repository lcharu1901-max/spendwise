# SpendWise — development instructions

@AGENTS.md

Personal **expense-only** intelligence dashboard (INR first). Read `docs/ARCHITECTURE.md` before
substantial work; `docs/CONFIGURATION.md` covers external services.

## Working agreement (from the project owner)

- **Always ask before executing.** Before running commands, editing files, committing, pushing,
  deploying or starting any task, describe what you plan to do and wait for explicit approval.
  Approval for one task does not carry over to the next. Reading files to answer a question is fine;
  anything that changes state needs a "yes" first.

## Non-negotiables

- **Expense-only.** Never add income, salary, balance, income-vs-expense or income-based savings rate.
- **Money is integer minor units (paise).** Use `src/lib/money.ts`: `parseToMinor` / `amountInputSchema`
  for input, `formatMoney` for display, `sumMinor` / `allocate` for arithmetic. Never `parseFloat(x) * 100`,
  never store or sum floats, never round-trip money through `Number.toFixed`.
- **Spend definitions** live in `docs/ARCHITECTURE.md §5`. Only `status='completed' AND NOT is_excluded`
  rows count. Gross spend, refunds (refund + reversal) and net spend are always reported separately.
- **Periods** come from `src/lib/time/periods.ts` using the user's `timezone` and `week_starts_on`
  (DB stores ISO 1=Mon..7=Sun; convert with `isoToWeekStartsOn`). Never use server-local time, never
  `new Date().getMonth()` for user-facing periods.
- **Comparisons** must use equivalent elapsed windows (`weekComparison` / `monthComparison`), surface
  `isPartial` / `clamped` in the UI, and treat a zero previous value as "no % change" (`percentChange` → null).
- **Month-end estimates** come from `src/lib/analytics/estimate.ts` (so far + trailing 28-day average), never a
  linear extrapolation of month-to-date. Leading periods with no data are trimmed, not shown as ₹0.
- **No fake data in production components.** Seed/demo data only in clearly labelled dev scripts.
- **LLMs never compute financial numbers.** Optional LLM text may explain numbers produced by code.
- **Potential savings ≠ actual savings.** Label projections as potential.
- **Gmail:** read-only scope; never store email bodies/snippets; every message goes through the
  `gmail_processed_messages` ledger; one purchase = one transaction + N `transaction_sources`.

## Security

- Secrets only in server modules guarded by `import "server-only"`; only `NEXT_PUBLIC_*` reach the browser.
- User data access: `src/lib/supabase/server.ts` (RLS as the user). The admin client
  (`src/lib/supabase/admin.ts`) bypasses RLS: use only for system-managed tables and always filter by an
  authenticated `user_id`.
- Verify identity with `supabase.auth.getClaims()` on the server, never `getSession()`.
- Validate every Server Action / route handler input with Zod.
- New tables: add `user_id`, enable RLS, add owner policies, use composite FKs `(x_id, user_id)` →
  `(id, user_id)`, and add tests to `supabase/tests/schema.test.ts`.

## Next.js 16 specifics (this is newer than most training data)

- `src/proxy.ts` replaces `middleware.ts`.
- `cacheComponents` is on: anything reading cookies/headers/session must be inside `<Suspense>`
  (or a Server Action / Route Handler). Push dynamic access down; don't `await` the session in layouts.
- Reading the clock (`new Date()`, `Date.now()`) or randomness in a Server Component requires
  `await io()` (from `next/cache`) first, inside a `<Suspense>` boundary; otherwise the request fails
  with `blocking-prerender-current-time`. All "now"-relative analytics must do this.
- `createClient()` in `src/lib/supabase/server.ts` already calls `io()` (supabase-js reads the clock).
- Check `node_modules/next/dist/docs/` before using an unfamiliar API.

## Commands

```bash
npm run dev          # local dev server
npm run check        # typecheck + lint + all tests (run before every commit)
npm run test:db      # migrations + RLS tests against PGlite (Postgres 17 WASM)
npm run build        # production build
npm run stack:start  # local Supabase-compatible stack without Docker (dev only)
npm run seed:dev     # labelled sample data for demo@spendwise.local (local stack only)
```

## Conventions

- TypeScript strict; no `any` in domain code. Pure calculation logic lives in `src/lib/**` with
  colocated `*.test.ts`; data access in `src/server/**`; UI in `src/components/**`.
- UI primitives are shadcn-style source in `src/components/ui` (the shadcn registry host is not
  reachable from the cloud dev environment, so components are written by hand in shadcn style on Radix).
- Migrations: new file `supabase/migrations/<yyyymmddhhmmss>_<name>.sql`; never edit an applied one.
- Merchant ≠ category ≠ payment method. Keep them separate everywhere.
- Every page needs loading, empty and error states.
- Statement import rules (what's selected, transfers, money in) live in `src/lib/import/plan.ts`;
  never import credits as income. Writes go through `import_statement_rows` only.
