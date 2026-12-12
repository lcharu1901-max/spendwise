"use client";
import { History, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { loadTransactionHistory } from "@/server/actions/transactions";
import type { HistoryEvent, RefData } from "@/server/transactions";
import { KIND_LABEL, SOURCE_LABEL, STATUS_LABEL, type ListRow } from "./format";

const FIELD_LABEL: Record<string, string> = {
  amount_paise: "Amount", description: "Description", occurred_at: "Date", kind: "Type", status: "Status",
  category_id: "Category", merchant_id: "Merchant", payment_method_id: "Payment method", reference: "Reference",
  notes: "Notes", tags: "Tags", is_excluded: "Excluded", refund_of_id: "Linked expense", source: "Source",
  subscription_id: "Subscription", dedupe_key: "", import_batch_id: "",
};

export function HistorySheet({ txn, onOpenChange, refData, currency, timezone }: {
  txn: ListRow | null; onOpenChange: (open: boolean) => void; refData: RefData; currency: CurrencyCode; timezone: string;
}) {
  // Results are tagged with the transaction they belong to, so a stale result is never shown.
  const [loaded, setLoaded] = useState<{ id: string; events: HistoryEvent[] | null; error: string | null } | null>(null);

  useEffect(() => {
    if (!txn) return;
    let live = true;
    loadTransactionHistory(txn.id).then((r) => {
      if (live) setLoaded({ id: txn.id, events: r.ok ? r.data ?? [] : null, error: r.ok ? null : r.error });
    });
    return () => { live = false; };
  }, [txn]);
  const current = loaded && txn && loaded.id === txn.id ? loaded : null;
  const events = current?.events ?? null;
  const error = current?.error ?? null;

  const when = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: timezone });
  const nameOf = (field: string, v: unknown): string => {
    if (v === null || v === undefined || v === "") return "—";
    if (field === "amount_paise") return formatMoney(Number(v), currency);
    if (field === "occurred_at") return when.format(new Date(String(v)));
    if (field === "category_id") return refData.categories.find((c) => c.id === v)?.name ?? "(deleted category)";
    if (field === "merchant_id") return refData.merchants.find((m) => m.id === v)?.name ?? "(deleted merchant)";
    if (field === "payment_method_id") return refData.paymentMethods.find((p) => p.id === v)?.name ?? "(deleted method)";
    if (field === "kind") return KIND_LABEL[v as keyof typeof KIND_LABEL] ?? String(v);
    if (field === "status") return STATUS_LABEL[v as keyof typeof STATUS_LABEL] ?? String(v);
    if (field === "source") return SOURCE_LABEL[v as keyof typeof SOURCE_LABEL] ?? String(v);
    if (field === "is_excluded") return v ? "Yes" : "No";
    if (Array.isArray(v)) return v.length ? v.join(", ") : "—";
    return String(v);
  };

  return (
    <Sheet open={!!txn} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-[400px] max-w-[100vw] bg-card">
        <div className="border-b border-border px-5 py-4 pr-12">
          <SheetTitle className="text-base font-semibold">History</SheetTitle>
          <SheetDescription className="truncate text-[13px] text-muted-foreground">{txn?.description}</SheetDescription>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {error && <p className="text-[13px] text-danger">{error}</p>}
          {!events && !error && <p className="flex items-center gap-2 text-[13px] text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading…</p>}
          {events && events.length === 0 && <EmptyState icon={History} title="No history yet" />}
          {events && events.length > 0 && (
            <ol className="relative space-y-5 border-l border-border pl-5">
              {events.map((e) => (
                <li key={e.id} className="relative">
                  <span className="absolute -left-[25px] top-1 size-2.5 rounded-full border-2 border-card bg-primary" />
                  <p className="text-[13px] font-medium">{e.action === "insert" ? "Created" : e.action === "update" ? "Edited" : "Deleted"}</p>
                  <p className="text-xs text-muted-foreground">{when.format(new Date(e.created_at))}</p>
                  {e.action === "insert" && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {nameOf("amount_paise", e.changes.amount_paise)} · {nameOf("source", e.changes.source)}
                    </p>
                  )}
                  {e.action === "update" && (
                    <ul className="mt-1.5 space-y-1">
                      {Object.entries(e.changes as Record<string, { from: unknown; to: unknown }>)
                        .filter(([k]) => FIELD_LABEL[k] !== "")
                        .map(([k, d]) => (
                          <li key={k} className="text-xs">
                            <span className="text-muted-foreground">{FIELD_LABEL[k] ?? k}: </span>
                            <span className="line-through decoration-1 text-muted-foreground">{nameOf(k, d.from)}</span>
                            <span className="text-muted-foreground"> → </span>
                            <span>{nameOf(k, d.to)}</span>
                          </li>
                        ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
