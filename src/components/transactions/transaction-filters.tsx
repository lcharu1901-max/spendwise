"use client";
import { Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import type { RefData } from "@/server/transactions";

const KEYS = ["from", "to", "category", "merchant", "pm", "kind", "status", "source", "tag"] as const;

export function TransactionFilters({ refData }: { refData: RefData }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [open, setOpen] = useState(() => KEYS.some((k) => params.get(k)));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const push = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete("page"); // any filter change returns to page 1
    const qs = next.toString();
    start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const onSearch = (v: string) => {
    setQ(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => push({ q: v.trim() || null }), 300);
  };

  const active = KEYS.filter((k) => params.get(k)).length;
  const sel = (key: (typeof KEYS)[number], label: string, options: { value: string; label: string }[]) => (
    <NativeSelect aria-label={label} value={params.get(key) ?? ""} onChange={(e) => push({ [key]: e.target.value || null })}
      className={cn(params.get(key) && "border-primary/50")}>
      <option value="">{label}: all</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </NativeSelect>
  );

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={q} onChange={(e) => onSearch(e.target.value)} placeholder="Search description, merchant, reference, notes"
            aria-label="Search transactions" className="pl-9" maxLength={100} />
          {pending && <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
        </div>
        <Button variant="secondary" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="txn-filters">
          <SlidersHorizontal /> <span className="hidden sm:inline">Filters</span>
          {active > 0 && <span className="rounded bg-primary px-1.5 text-[11px] text-primary-foreground">{active}</span>}
        </Button>
      </div>
      {open && (
        <div id="txn-filters" className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
          <label className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            From <Input type="date" value={params.get("from") ?? ""} onChange={(e) => push({ from: e.target.value || null })} aria-label="From date" />
          </label>
          <label className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            To <Input type="date" value={params.get("to") ?? ""} onChange={(e) => push({ to: e.target.value || null })} aria-label="To date" />
          </label>
          {sel("category", "Category", [{ value: "none", label: "Uncategorised" }, ...refData.categories.map((c) => ({ value: c.id, label: c.name }))])}
          {sel("merchant", "Merchant", refData.merchants.map((m) => ({ value: m.id, label: m.name })))}
          {sel("pm", "Payment", refData.paymentMethods.map((p) => ({ value: p.id, label: p.name })))}
          {sel("kind", "Type", [{ value: "expense", label: "Expenses" }, { value: "refund", label: "Refunds" }, { value: "reversal", label: "Reversals" }])}
          {sel("status", "Status", [{ value: "completed", label: "Completed" }, { value: "pending", label: "Pending" }, { value: "failed", label: "Failed" }, { value: "cancelled", label: "Cancelled" }])}
          {sel("source", "Source", [{ value: "manual", label: "Manual" }, { value: "csv", label: "Statement import" }, { value: "gmail", label: "Gmail" }])}
          <Input placeholder="Tag" aria-label="Tag" defaultValue={params.get("tag") ?? ""} maxLength={30}
            onKeyDown={(e) => { if (e.key === "Enter") push({ tag: e.currentTarget.value.trim().replace(/^#/, "") || null }); }}
            onBlur={(e) => { const v = e.currentTarget.value.trim().replace(/^#/, ""); if (v !== (params.get("tag") ?? "")) push({ tag: v || null }); }} />
          {(active > 0 || params.get("q")) && (
            <Button variant="ghost" onClick={() => { setQ(""); start(() => router.replace(pathname, { scroll: false })); }}>
              <X /> Clear all
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
