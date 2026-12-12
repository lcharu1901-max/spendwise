import Link from "next/link";

// Placeholder until Phase 2 builds the Overview dashboard.
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-4 px-6 py-24">
      <p className="text-sm font-medium tracking-wide text-zinc-500">SpendWise · Phase 1</p>
      <h1 className="text-3xl font-semibold tracking-tight">Foundation is in place.</h1>
      <p className="text-zinc-400">
        Schema, security and core calculation libraries are ready. The dashboard arrives in Phase 2.
      </p>
      <Link href="/setup" className="text-sm text-emerald-400 underline-offset-4 hover:underline">
        View configuration status →
      </Link>
    </main>
  );
}
