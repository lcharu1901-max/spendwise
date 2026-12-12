"use client";
import { Loader2 } from "lucide-react";
import { useActionState, useEffect, useId } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import type { ActionResult } from "@/server/action-result";
import { recordRefund } from "@/server/actions/transactions";
import { minorToInput, nowLocal, type ListRow } from "./format";

export function RefundDialog({ txn, onOpenChange, timezone, currency }: {
  txn: ListRow | null; onOpenChange: (open: boolean) => void; timezone: string; currency: CurrencyCode;
}) {
  return (
    <Dialog open={!!txn} onOpenChange={onOpenChange}>
      <DialogContent>
        {txn && <RefundForm key={txn.id} txn={txn} onDone={() => onOpenChange(false)} timezone={timezone} currency={currency} />}
      </DialogContent>
    </Dialog>
  );
}

function RefundForm({ txn, onDone, timezone, currency }: { txn: ListRow; onDone: () => void; timezone: string; currency: CurrencyCode }) {
  const [state, action, pending] = useActionState<ActionResult<{ id: string }> | null, FormData>(recordRefund.bind(null, txn.id), null);
  const uid = useId();
  const remaining = txn.amount_paise - txn.refundedPaise;
  const today = nowLocal(timezone);

  useEffect(() => {
    if (state?.ok) {
      toast.success(state.message ?? "Refund recorded");
      onDone();
    }
  }, [state, onDone]);
  const fe = state && !state.ok ? state.fieldErrors ?? {} : {};

  return (
    <form action={action} className="grid gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>Record refund</DialogTitle>
        <DialogDescription>
          For “{txn.description}” ({formatMoney(txn.amount_paise, currency)}).
          {txn.refundedPaise > 0 && ` ${formatMoney(txn.refundedPaise, currency)} already refunded.`} Refunds are shown separately from spend.
        </DialogDescription>
      </DialogHeader>
      <Field id={`${uid}-amount`} label="Amount" error={fe.amount} hint={`Up to ${formatMoney(remaining, currency)}`}>
        <Input id={`${uid}-amount`} name="amount" inputMode="decimal" required defaultValue={minorToInput(remaining)} className="tabular" aria-invalid={!!fe.amount} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id={`${uid}-date`} label="Date" error={fe.date}>
          <Input id={`${uid}-date`} name="date" type="date" required defaultValue={today.date} aria-invalid={!!fe.date} />
        </Field>
        <Field id={`${uid}-kind`} label="Type" hint="Reversal = failed or cancelled payment returned.">
          <NativeSelect id={`${uid}-kind`} name="kind" defaultValue="refund">
            <option value="refund">Refund</option>
            <option value="reversal">Reversal</option>
          </NativeSelect>
        </Field>
      </div>
      <input type="hidden" name="time" value={today.time} />
      <Field id={`${uid}-notes`} label="Notes (optional)">
        <Input id={`${uid}-notes`} name="notes" maxLength={2000} />
      </Field>
      {state && !state.ok && !state.fieldErrors && <p role="alert" className="text-[13px] text-danger">{state.error}</p>}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Record refund</Button>
      </DialogFooter>
    </form>
  );
}
