import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export function Pagination({ page, pageCount, params, total }: { page: number; pageCount: number; params: Record<string, string | string[] | undefined>; total: number }) {
  if (pageCount <= 1) return null;
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (typeof v === "string" && v && k !== "page") sp.set(k, v);
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return qs ? `/transactions?${qs}` : "/transactions";
  };
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-[13px] text-muted-foreground sm:px-5">
      <span>Page {page} of {pageCount} · {total.toLocaleString("en-IN")} transactions</span>
      <div className="flex gap-2">
        {page > 1 ? <Button asChild variant="secondary" size="sm"><Link href={href(page - 1)} scroll={false}><ChevronLeft /> Prev</Link></Button>
          : <Button variant="secondary" size="sm" disabled><ChevronLeft /> Prev</Button>}
        {page < pageCount ? <Button asChild variant="secondary" size="sm"><Link href={href(page + 1)} scroll={false}>Next <ChevronRight /></Link></Button>
          : <Button variant="secondary" size="sm" disabled>Next <ChevronRight /></Button>}
      </div>
    </nav>
  );
}
