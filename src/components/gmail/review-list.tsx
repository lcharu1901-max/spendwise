"use client";
import { Check, GitMerge, Inbox, Loader2, X } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { EmptyState } from "@/components/empty-state";
import { runAction, useActionFeedback } from "@/components/settings/use-action-feedback";
import { minorToInput } from "@/components/transactions/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import type { ActionResult } from "@/server/action-result";
import { approveReview, mergeReview, rejectReview } from "@/server/actions/gmail";
import type { ReviewItem } from "@/server/gmail/status";

type Ref = { id: string; name: string };
const TYPE: Record<string, string> = { upi_alert: "UPI alert", card_alert: "Card alert", bank_debit: "Bank debit", order_confirmation: "Order", payment_confirmation: "Payment", receipt: "Receipt", refund: "Refund", pending: "Pending" };

export function ReviewList({ items, categories, merchants, currency, timezone }: { items: ReviewItem[]; categories: Ref[]; merchants: Ref[]; currency: CurrencyCode; timezone: string }) {
  const [editing, setEditing] = useState<ReviewItem | null>(null);
  const [pending, start] = useTransition();
  const fmt = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: timezone }).format(new Date(iso));
  if (!items.length) {
    return <div className="rounded-xl border border-border bg-card"><EmptyState icon={Inbox} title="Nothing to review">Gmail transactions SpendWise isn’t sure about will appear here.</EmptyState></div>;
  }
  return (
    <>
      <ul className="space-y-3">
        {items.map((i) => {
          const x = i.extracted;
          return (
            <li key={i.id} className="rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold tabular">{x.amount_paise ? formatMoney(x.amount_paise, currency) : "Amount not found"}
                    {x.kind === "refund" && <Badge variant="success" className="ml-2">Refund</Badge>}</p>
                  <p className="mt-0.5 text-[13px]">{x.merchant_name ?? x.merchant_raw ?? "Unknown merchant"} · {fmt(x.occurred_at)}</p>
                  <p className="mt-1 truncate text-xs text-muted-foreground" title={i.email_subject ?? ""}>{i.email_from} — {i.email_subject}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="neutral">{TYPE[x.email_type] ?? x.email_type}</Badge>
                  <Badge variant={i.confidence >= 0.7 ? "default" : "warning"}>{Math.round(i.confidence * 100)}% sure</Badge>
                </div>
              </div>
              {i.reasons.length > 0 && <ul className="mt-2 flex flex-wrap gap-1.5">{i.reasons.map((r) => <li key={r} className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">{r}</li>)}</ul>}
              {i.duplicate && (
                <p className="mt-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-xs">
                  May be the same purchase as <span className="font-medium">{i.duplicate.description}</span> ({formatMoney(i.duplicate.amount_paise, currency)}, {fmt(i.duplicate.occurred_at)}).
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => setEditing(i)}><Check /> Add as transaction</Button>
                {i.duplicate && <Button size="sm" variant="secondary" disabled={pending} onClick={() => start(async () => { await runAction(mergeReview(i.id, i.duplicate!.id)); })}><GitMerge /> Same purchase — attach</Button>}
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { await runAction(rejectReview(i.id)); })}><X /> Dismiss</Button>
              </div>
            </li>
          );
        })}
      </ul>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>{editing && <ApproveForm key={editing.id} item={editing} categories={categories} merchants={merchants} timezone={timezone} onDone={() => setEditing(null)} />}</DialogContent>
      </Dialog>
    </>
  );
}

function ApproveForm({ item, categories, merchants, timezone, onDone }: { item: ReviewItem; categories: Ref[]; merchants: Ref[]; timezone: string; onDone: () => void }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(approveReview.bind(null, item.id), null);
  const fe = useActionFeedback(state, onDone);
  const x = item.extracted;
  const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(x.occurred_at));
  return (
    <form action={action} className="grid gap-4" noValidate>
      <DialogHeader><DialogTitle>Add transaction</DialogTitle><DialogDescription>Check the details taken from the email.</DialogDescription></DialogHeader>
      <Field id="r-desc" label="Description" error={fe.description}><Input id="r-desc" name="description" defaultValue={x.merchant_name ?? x.merchant_raw ?? ""} maxLength={500} required /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="r-amt" label="Amount" error={fe.amount}><Input id="r-amt" name="amount" inputMode="decimal" defaultValue={x.amount_paise ? minorToInput(x.amount_paise) : ""} required /></Field>
        <Field id="r-date" label="Date" error={fe.date}><Input id="r-date" name="date" type="date" defaultValue={localDate} required /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field id="r-cat" label="Category" error={fe.categoryId}>
          <NativeSelect id="r-cat" name="categoryId" defaultValue={item.suggested_category_id ?? ""}><option value="">Uncategorised</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect>
        </Field>
        <Field id="r-mer" label="Merchant" error={fe.merchantId}>
          <NativeSelect id="r-mer" name="merchantId" defaultValue={item.suggested_merchant_id ?? ""}><option value="">None</option>{merchants.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</NativeSelect>
        </Field>
      </div>
      <Field id="r-kind" label="Type"><NativeSelect id="r-kind" name="kind" defaultValue={x.kind}><option value="expense">Expense</option><option value="refund">Refund</option></NativeSelect></Field>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Add</Button>
      </DialogFooter>
    </form>
  );
}
