import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

export const metadata: Metadata = { title: "Setup" };

// Reports only whether each variable is present — never its value.
const GROUPS: { title: string; vars: string[] }[] = [
  { title: "Supabase (required)", vars: ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "NEXT_PUBLIC_APP_URL"] },
  { title: "Gmail integration (optional)", vars: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "TOKEN_ENCRYPTION_KEY", "CRON_SECRET"] },
];

async function Status() {
  await connection(); // evaluate at request time, not at build time
  return (
    <div className="space-y-8">
      {GROUPS.map((g) => (
        <section key={g.title}>
          <h2 className="mb-3 text-sm font-medium text-zinc-400">{g.title}</h2>
          <ul className="divide-y divide-white/5 rounded-xl border border-white/10">
            {g.vars.map((v) => {
              const ok = Boolean(process.env[v]);
              return (
                <li key={v} className="flex items-center justify-between px-4 py-3 font-mono text-sm">
                  <span>{v}</span>
                  <span className={ok ? "text-emerald-400" : "text-zinc-500"}>{ok ? "configured" : "missing"}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

export default function SetupPage() {
  return (
    <main className="mx-auto w-full max-w-2xl px-6 py-16">
      <h1 className="mb-2 text-2xl font-semibold tracking-tight">Configuration status</h1>
      <p className="mb-10 text-zinc-400">
        Copy <code className="font-mono">.env.example</code> to <code className="font-mono">.env.local</code> and follow{" "}
        <code className="font-mono">docs/CONFIGURATION.md</code>.
      </p>
      <Suspense fallback={<p className="text-zinc-500">Checking…</p>}>
        <Status />
      </Suspense>
    </main>
  );
}
