# SpendWise

Personal expense intelligence: where your money goes, which platforms take the most, how spending
moves week to week and month to month, and where it can be reduced. Expense-only, INR first.

**Stack:** Next.js 16 · TypeScript · Tailwind CSS 4 · shadcn-style UI on Radix · Supabase (Postgres + RLS)
· Recharts · Zod · date-fns · PapaParse · Gmail API · Vercel.

## Quick start

```bash
npm install
cp .env.example .env.local   # fill in — see docs/CONFIGURATION.md
npx supabase db push         # after `supabase link`
npm run dev
```

Without configuration the app redirects to `/setup`, which lists what is missing.
In development, `/preview` shows the dashboard with clearly labelled sample data.

### Local database without Docker

```bash
npm run stack:start          # Postgres + PostgREST + Supabase Auth; applies migrations
cp .local-stack/env .env.local
npm run seed:dev             # optional: demo@spendwise.local with labelled [Sample] data
npm run dev
```

See `scripts/local-stack/README.md`. Development only.

## Docs

- [Architecture, data model and calculation rules](docs/ARCHITECTURE.md)
- [Configuration: Supabase, Google Cloud, Vercel](docs/CONFIGURATION.md)
- [Development instructions](CLAUDE.md)

## Testing

```bash
npm run check      # typecheck + lint + unit and database (RLS) tests
npm run test:it    # Gmail sync integration test against the local stack
npm run test:e2e   # browser smoke test against a running app + local stack
```

## Status

All 8 phases complete: transactions and CSV import, analytics and comparisons, budgets and alerts,
insights and potential savings, Gmail import with a review queue, subscriptions, savings goals, the
spending calendar, CSV export, and security hardening. Deployment steps: `docs/CONFIGURATION.md`.
