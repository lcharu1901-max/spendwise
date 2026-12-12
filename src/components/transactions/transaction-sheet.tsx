"use client";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useActionState, useEffect, useId } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { createTransaction, updateTransaction, type SaveResult } from "@/server/actions/transactions";
import type { RefData } from "@/server/transactions";
import { localParts, minorToInput, nowLocal, type ListRow } from "./format";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  txn: ListRow | null;
  refData: RefData;
  timezone: string;
  currency: CurrencyCode;
}

export function TransactionSheet(props: Props) {
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent side="right" className="w-[440px] max-w-[100vw] bg-card">
        <div className="border-b border-border px-5 py-4 pr-12">
          <SheetTitle className="text-base font-semibold">{props.txn ? "Edit transaction" : "Add transaction"}</SheetTitle>
          <SheetDescription className="text-[13px] text-muted-foreground">
            {props.txn ? "Changes are recorded in the transaction's history." : "Record an expense. Refunds are recorded from the original expense."}
          </SheetDescription>
        </div>
        {/* Remount per transaction so defaults and action state reset. */}
        {props.open && <TransactionForm key={props.txn?.id ?? "new"} {...props} />}
      </SheetContent>
    </Sheet>
  );
}

function TransactionForm({ txn, refData, timezone, currency, onOpenChange }: Props) {
  const action = txn ? updateTransaction.bind(null, txn.id) : createTransaction;
  const [state, formAction, pending] = useActionState<SaveResult | null, FormData>(action, null);
  const uid = useId();
  const id = (n: string) => `${uid}-${n}`;

  useEffect(() => {
    if (state?.ok) {
      toast.success(state.message ?? "Saved");
      onOpenChange(false);
    } else if (state && !state.ok && !("duplicate" in state) && !state.fieldErrors) {
      toast.error(state.error);
    }
  }, [state, onOpenChange]);

  const fe = state && !state.ok && "fieldErrors" in state ? state.fieldErrors ?? {} : {};
  const duplicate = state && !state.ok && "duplicate" in state ? state.duplicate : null;
  const when = txn ? localParts(txn.occurred_at, timezone) : nowLocal(timezone);
  const merchantName = txn?.merchant_id ? refData.merchants.find((m) => m.id === txn.merchant_id)?.name ?? "" : "";
  const categories = refData.categories.filter((c) => !c.is_archived || c.id === txn?.category_id);
  const methods = refData.paymentMethods.filter((p) => !p.is_archived || p.id === txn?.payment_method_id);
  const linkedRefund = Boolean(txn?.refund_of_id);
  const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: timezone });

  return (
    <form action={formAction} className="flex min-h-0 flex-1 flex-col" noValidate>
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
        <Field id={id("amount")} label={`Amount (${currency})`} error={fe.amount}>
          <Input id={id("amount")} name="amount" inputMode="decimal" autoComplete="off" required autoFocus={!txn}
            placeholder="0.00" defaultValue={txn ? minorToInput(txn.amount_paise) : ""} aria-invalid={!!fe.amount} className="h-11 text-lg tabular" />
        </Field>
        <Field id={id("description")} label="Description" error={fe.description} hint="What you'd search for later, e.g. “Swiggy dinner”.">
          <Input id={id("description")} name="description" required maxLength={500} defaultValue={txn?.description ?? ""} aria-invalid={!!fe.description} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id={id("date")} label="Date" error={fe.date}>
            <Input id={id("date")} name="date" type="date" required defaultValue={when.date} aria-invalid={!!fe.date} />
          </Field>
          <Field id={id("time")} label="Time" error={fe.time}>
            <Input id={id("time")} name="time" type="time" defaultValue={when.time} />
          </Field>
        </div>
        <Field id={id("merchant")} label="Merchant / platform" error={fe.merchantName} hint="Leave empty to detect it from the description.">
          <Input id={id("merchant")} name="merchantName" list={id("merchants")} maxLength={80} autoComplete="off" defaultValue={merchantName} placeholder="Auto-detect" />
          <datalist id={id("merchants")}>
            {refData.merchants.map((m) => <option key={m.id} value={m.name} />)}
          </datalist>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field id={id("category")} label="Category" error={fe.categoryId}>
            <NativeSelect id={id("category")} name="categoryId" defaultValue={txn?.category_id ?? ""}>
              <option value="">Auto (merchant default)</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.is_archived ? " (archived)" : ""}</option>)}
            </NativeSelect>
          </Field>
          <Field id={id("pm")} label="Paid with" error={fe.paymentMethodId}>
            <NativeSelect id={id("pm")} name="paymentMethodId" defaultValue={txn?.payment_method_id ?? ""}>
              <option value="">Not specified</option>
              {methods.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </NativeSelect>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field id={id("kind")} label="Type" error={fe.kind} hint={linkedRefund ? "Linked to an expense" : undefined}>
            <NativeSelect id={id("kind")} name="kind" defaultValue={txn?.kind ?? "expense"}>
              <option value="expense" disabled={linkedRefund}>Expense</option>
              <option value="refund">Refund</option>
              <option value="reversal">Reversal</option>
            </NativeSelect>
          </Field>
          <Field id={id("status")} label="Status" error={fe.status}>
            <NativeSelect id={id("status")} name="status" defaultValue={txn?.status ?? "completed"}>
              <option value="completed">Completed</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled</option>
            </NativeSelect>
          </Field>
        </div>
        <Field id={id("reference")} label="Reference" error={fe.reference} hint="UTR, order ID or bank reference. Helps detect duplicates.">
          <Input id={id("reference")} name="reference" maxLength={120} defaultValue={txn?.reference ?? ""} autoComplete="off" />
        </Field>
        <Field id={id("tags")} label="Tags" error={fe.tags} hint="Comma separated, e.g. trip-goa, work">
          <Input id={id("tags")} name="tags" defaultValue={txn?.tags.join(", ") ?? ""} autoComplete="off" />
        </Field>
        <Field id={id("notes")} label="Notes" error={fe.notes}>
          <Textarea id={id("notes")} name="notes" maxLength={2000} rows={2} defaultValue={txn?.notes ?? ""} />
        </Field>
        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border p-3">
          <Checkbox name="isExcluded" defaultChecked={txn?.is_excluded ?? false} className="mt-0.5" />
          <span className="text-[13px]">
            <span className="font-medium">Exclude from analytics</span>
            <span className="block text-muted-foreground">For transfers to your own accounts or reimbursable costs. Kept in the list, not counted in spend.</span>
          </span>
        </label>

        {duplicate && (
          <div role="alert" className="rounded-lg border border-warning/40 bg-warning-soft p-3 text-[13px]">
            <p className="flex items-center gap-1.5 font-medium text-warning"><AlertTriangle className="size-4" /> {state && !state.ok ? state.error : ""}</p>
            <p className="mt-1 text-foreground">
              {duplicate.description} · {formatMoney(duplicate.amountPaise, currency)} · {dateFmt.format(new Date(duplicate.occurredAt))}
            </p>
            <p className="mt-1 text-muted-foreground">If this is a separate purchase, save it anyway.</p>
          </div>
        )}
      </div>
      <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
        {duplicate ? (
          <Button type="submit" name="confirmDuplicate" value="1" disabled={pending}>
            {pending && <Loader2 className="animate-spin" />} Save anyway
          </Button>
        ) : (
          <Button type="submit" disabled={pending}>
            {pending && <Loader2 className="animate-spin" />} {txn ? "Save changes" : "Add transaction"}
          </Button>
        )}
      </div>
    </form>
  );
}
