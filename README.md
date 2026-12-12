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

## Docs

- [Architecture, data model and calculation rules](docs/ARCHITECTURE.md)
- [Configuration: Supabase, Google Cloud, Vercel](docs/CONFIGURATION.md)
- [Development instructions](CLAUDE.md)

## Status

Phases 1–2 of 8 complete (foundation; design system, navigation, auth and Overview dashboard). See the phase plan in `docs/ARCHITECTURE.md`.
