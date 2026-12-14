import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";
import { Logo } from "@/components/layout/logo";

export const metadata: Metadata = { title: "Sign in" };

async function LoginFormWithParams({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  const error = typeof sp.error === "string" ? sp.error : undefined;
  return <LoginForm next={next} error={error} />;
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="relative flex min-h-dvh flex-1 items-center justify-center px-4 py-16">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(60%_60%_at_50%_0%,color-mix(in_oklab,var(--primary)_14%,transparent),transparent)]"
      />
      <div className="relative w-full max-w-sm">
        <Logo className="mb-10 justify-center" />
        <div className="rounded-2xl border border-border bg-card p-7 shadow-xl shadow-black/[0.03] dark:shadow-black/40">
          <h1 className="text-xl font-semibold tracking-tight">Sign in</h1>
          <p className="mb-6 mt-1 text-sm text-muted-foreground">Know where every rupee goes.</p>
          <Suspense fallback={<div className="h-48" />}>
            <LoginFormWithParams searchParams={searchParams} />
          </Suspense>
        </div>
        <p className="mt-6 text-center text-xs text-subtle-foreground">
          Your data is private to your account and protected by row-level security.
        </p>
        <p className="mt-2 text-center text-xs text-subtle-foreground">
          <Link href="/privacy" className="hover:text-foreground hover:underline">Privacy</Link> · <Link href="/terms" className="hover:text-foreground hover:underline">Terms</Link>
        </p>
      </div>
    </main>
  );
}
