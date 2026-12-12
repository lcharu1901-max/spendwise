import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-24 text-center">
      <p className="text-sm text-muted-foreground">404</p>
      <h1 className="text-xl font-semibold">This page doesn&apos;t exist</h1>
      <Button asChild variant="secondary" size="sm" className="mt-2"><Link href="/">Back to overview</Link></Button>
    </main>
  );
}
