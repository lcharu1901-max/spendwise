"use client";
import { History, MoreHorizontal, Pencil, Plus, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { useCallback, useState } from "react";
import { CategoryIcon } from "@/components/category-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { RefData } from "@/server/transactions";
import { DeleteDialog } from "./delete-dialog";
import { SOURCE_LABEL, type ListRow } from "./format";
import { HistorySheet } from "./history-sheet";
import { RefundDialog } from "./refund-dialog";
import { TransactionSheet } from "./transaction-sheet";

interface Shared {
  refData: RefData;
  timezone: string;
  currency: CurrencyCode;
}

/** "Add transaction" button with its own sheet (rendered in the page header). */
export function AddTransactionButton(props: Shared) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}><Plus /> Add<span className="hidden sm:inline"> transaction</span></Button>
      <TransactionSheet open={open} onOpenChange={setOpen} txn={null} {...props} />
    </>
  );
}

export function TransactionsView({ rows, ...shared }: Shared & { rows: ListRow[] }) {
  const { refData, timezone, currency } = shared;
  const [editing, setEditing] = useState<ListRow | null>(null);
  const [refunding, setRefunding] = useState<ListRow | null>(null);
  const [deleting, setDeleting] = useState<ListRow | null>(null);
  const [history, setHistory] = useState<ListRow | null>(null);

  const cats = new Map(refData.categories.map((c) => [c.id, c]));
  const merchants = new Map(refData.merchants.map((m) => [m.id, m.name]));
  const methods = new Map(refData.paymentMethods.map((p) => [p.id, p.name]));
  const dayFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: timezone });
  const timeFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: timezone });
  const dayKey = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: timezone });

  const closeEdit = useCallback((o: boolean) => { if (!o) setEditing(null); }, []);
  const closeRefund = useCallback((o: boolean) => { if (!o) setRefunding(null); }, []);
  const closeDelete = useCallback((o: boolean) => { if (!o) setDeleting(null); }, []);
  const closeHistory = useCallback((o: boolean) => { if (!o) setHistory(null); }, []);

  // Group by local day for the list.
  const groups: { key: string; label: string; rows: ListRow[] }[] = [];
  for (const r of rows) {
    const d = new Date(r.occurred_at);
    const key = dayKey.format(d);
    const g = groups.at(-1);
    if (g?.key === key) g.rows.push(r);
    else groups.push({ key, label: dayFmt.format(d), rows: [r] });
  }

  return (
    <>
      <div className="divide-y divide-border">
        {groups.map((g) => (
          <section key={g.key} aria-label={g.label}>
            <h3 className="sticky top-0 z-[1] bg-card/95 px-4 py-2 text-xs font-medium text-muted-foreground backdrop-blur sm:px-5">{g.label}</h3>
            <ul>
              {g.rows.map((t) => {
                const cat = t.category_id ? cats.get(t.category_id) : undefined;
                const merchant = t.merchant_id ? merchants.get(t.merchant_id) : undefined;
                const credit = t.kind !== "expense";
                const notCounted = t.status !== "completed" || t.is_excluded;
                const refundable = t.kind === "expense" && t.status === "completed" && t.amount_paise - t.refundedPaise > 0;
                // Statement rows without a time are stored at local noon; don't present that placeholder as a real time.
                const time = timeFmt.format(new Date(t.occurred_at));
                const showTime = !(t.source === "csv" && /^12:00\s*pm$/i.test(time));
                const meta = [cat?.name ?? "Uncategorised", t.payment_method_id ? methods.get(t.payment_method_id) : null, showTime ? time : null].filter(Boolean);
                return (
                  <li key={t.id} className="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-accent/40 sm:px-5">
                    <CategoryIcon icon={cat?.icon} />
                    <button type="button" onClick={() => setEditing(t)} className="min-w-0 flex-1 text-left focus-visible:outline-none">
                      <p className="truncate text-[13.5px] font-medium">{merchant ?? t.description}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {merchant && <span className="hidden md:inline">{t.description} · </span>}
                        {meta.join(" · ")}
                      </p>
                    </button>
                    <div className="hidden shrink-0 flex-wrap justify-end gap-1 lg:flex">
                      {t.tags.slice(0, 2).map((tag) => <Badge key={tag} variant="outline">#{tag}</Badge>)}
                      {t.source !== "manual" && <Badge variant="outline">{SOURCE_LABEL[t.source]}</Badge>}
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className={cn("text-[13.5px] font-medium tabular", credit && "text-success", notCounted && "text-muted-foreground line-through decoration-1")}>
                        {credit ? "+" : ""}{formatMoney(t.amount_paise, currency)}
                      </span>
                      <span className="flex gap-1">
                        {t.kind === "refund" && <Badge variant="success">Refund</Badge>}
                        {t.kind === "reversal" && <Badge variant="success">Reversal</Badge>}
                        {t.refundedPaise > 0 && (
                          <Badge variant="success" title={`${formatMoney(t.refundedPaise, currency)} refunded`}>
                            <Undo2 />{t.refundedPaise >= t.amount_paise ? "Refunded" : "Part refunded"}
                          </Badge>
                        )}
                        {t.status === "pending" && <Badge variant="warning">Pending</Badge>}
                        {(t.status === "failed" || t.status === "cancelled") && <Badge variant="neutral">{t.status === "failed" ? "Failed" : "Cancelled"}</Badge>}
                        {t.is_excluded && <Badge variant="neutral">Excluded</Badge>}
                      </span>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${t.description}`} className="shrink-0 sm:opacity-60 sm:group-hover:opacity-100">
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuItem onSelect={() => setEditing(t)}><Pencil /> Edit</DropdownMenuItem>
                        {refundable && <DropdownMenuItem onSelect={() => setRefunding(t)}><RotateCcw /> Record refund</DropdownMenuItem>}
                        <DropdownMenuItem onSelect={() => setHistory(t)}><History /> History</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => setDeleting(t)} className="text-danger focus:text-danger"><Trash2 /> Delete</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <TransactionSheet open={!!editing} onOpenChange={closeEdit} txn={editing} {...shared} />
      <RefundDialog txn={refunding} onOpenChange={closeRefund} timezone={timezone} currency={currency} />
      <DeleteDialog txn={deleting} onOpenChange={closeDelete} currency={currency} />
      <HistorySheet txn={history} onOpenChange={closeHistory} refData={refData} currency={currency} timezone={timezone} />
    </>
  );
}
