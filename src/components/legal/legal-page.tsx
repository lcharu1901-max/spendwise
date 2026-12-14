import Link from "next/link";
import { Logo } from "@/components/layout/logo";

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-2xl px-5 py-12">
      <Link href="/login" aria-label="SpendWise home"><Logo className="mb-10" /></Link>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Last updated {updated}</p>
      <div className="mt-8 space-y-6 text-[14.5px] leading-relaxed text-muted-foreground [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-foreground [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1">
        {children}
      </div>
      <p className="mt-12 text-sm"><Link href="/privacy" className="text-primary hover:underline">Privacy</Link> · <Link href="/terms" className="text-primary hover:underline">Terms</Link> · <Link href="/login" className="text-primary hover:underline">Sign in</Link></p>
    </main>
  );
}
