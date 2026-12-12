"use client";
import { Archive, ArchiveRestore, CreditCard, Loader2, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { ActionResult } from "@/server/action-result";
import { createPaymentMethod, deletePaymentMethod, setPaymentMethodArchived, updatePaymentMethod } from "@/server/actions/settings";
import type { PaymentMethodRow } from "@/server/settings";
import { runAction, useActionFeedback } from "./use-action-feedback";

export const PM_TYPE_LABEL: Record<string, string> = {
  upi: "UPI", credit_card: "Credit card", debit_card: "Debit card", net_banking: "Net banking", wallet: "Wallet", cash: "Cash", bnpl: "Pay later", other: "Other",
};

export function PaymentMethodsManager({ methods }: { methods: PaymentMethodRow[] }) {
  const [editing, setEditing] = useState<PaymentMethodRow | "new" | null>(null);
  const [deleting, setDeleting] = useState<PaymentMethodRow | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button size="sm" onClick={() => setEditing("new")}><Plus /> New payment method</Button></div>
      {methods.length === 0 ? (
        <EmptyState icon={CreditCard} title="No payment methods" className="rounded-xl border border-border bg-card">Add the cards, UPI apps and wallets you pay with.</EmptyState>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {methods.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-muted/50 text-muted-foreground"><CreditCard className="size-4" /></span>
              <div className="min-w-0 flex-1">
                <p className={`truncate text-[13.5px] font-medium ${p.is_archived ? "text-muted-foreground" : ""}`}>{p.name}</p>
                <p className="truncate text-xs text-muted-foreground">{[PM_TYPE_LABEL[p.type] ?? p.type, p.provider, p.last4 && `•••• ${p.last4}`].filter(Boolean).join(" · ")}</p>
              </div>
              {p.is_archived && <Badge variant="neutral">Archived</Badge>}
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Actions for ${p.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onSelect={() => setEditing(p)}><Pencil /> Edit</DropdownMenuItem>
                  <DropdownMenuItem disabled={pending} onSelect={() => start(async () => { await runAction(setPaymentMethodArchived(p.id, !p.is_archived)); })}>
                    {p.is_archived ? <><ArchiveRestore /> Restore</> : <><Archive /> Archive</>}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-danger focus:text-danger" onSelect={() => setDeleting(p)}><Trash2 /> Delete</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-subtle-foreground">Only the last 4 digits of a card are stored, never the full number.</p>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>{editing && <PmForm key={editing === "new" ? "new" : editing.id} pm={editing === "new" ? null : editing} onDone={() => setEditing(null)} />}</DialogContent>
      </Dialog>
      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete “{deleting?.name}”?</DialogTitle>
            <DialogDescription>Transactions paid with it are kept without a payment method. Archive it instead to keep that link.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="destructive" disabled={pending} onClick={() => start(async () => { if (deleting && (await runAction(deletePaymentMethod(deleting.id)))) setDeleting(null); })}>
              {pending && <Loader2 className="animate-spin" />} Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PmForm({ pm, onDone }: { pm: PaymentMethodRow | null; onDone: () => void }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(pm ? updatePaymentMethod.bind(null, pm.id) : createPaymentMethod, null);
  const fe = useActionFeedback(state, onDone);
  return (
    <form action={action} className="grid gap-4" noValidate>
      <DialogHeader><DialogTitle>{pm ? "Edit payment method" : "New payment method"}</DialogTitle></DialogHeader>
      <Field id="pm-name" label="Name" error={fe.name} hint="e.g. HDFC Millennia, Google Pay"><Input id="pm-name" name="name" defaultValue={pm?.name ?? ""} maxLength={60} required autoFocus /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="pm-type" label="Type" error={fe.type}>
          <NativeSelect id="pm-type" name="type" defaultValue={pm?.type ?? "upi"}>
            {Object.entries(PM_TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </NativeSelect>
        </Field>
        <Field id="pm-last4" label="Last 4 digits" error={fe.last4}><Input id="pm-last4" name="last4" defaultValue={pm?.last4 ?? ""} inputMode="numeric" maxLength={4} pattern="\d{4}" /></Field>
      </div>
      <Field id="pm-provider" label="Bank / provider" error={fe.provider}><Input id="pm-provider" name="provider" defaultValue={pm?.provider ?? ""} maxLength={60} /></Field>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Save</Button>
      </DialogFooter>
    </form>
  );
}
