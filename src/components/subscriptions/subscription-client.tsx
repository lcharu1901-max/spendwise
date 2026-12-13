"use client";
import { Check, Loader2, MoreHorizontal, Pause, Pencil, Play, Plus, Trash2, X, XCircle } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { runAction, useActionFeedback } from "@/components/settings/use-action-feedback";
import { minorToInput } from "@/components/transactions/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { ActionResult } from "@/server/action-result";
import { deleteSubscription, dismissDetected, saveSubscription, setSubscriptionStatus } from "@/server/actions/subscriptions";

type Ref = { id: string; name: string };
export interface SubDraft {
  id?: string; name: string; amountPaise: number | null; interval: string; intervalDays?: number | null; lastChargedOn?: string | null;
  merchantId?: string | null; categoryId?: string | null; detection?: "auto" | "manual"; confidence?: number | null;
}
const INTERVALS: [string, string][] = [["weekly", "Weekly"], ["monthly", "Monthly"], ["quarterly", "Every 3 months"], ["semiannual", "Every 6 months"], ["annual", "Yearly"], ["custom", "Custom"]];

export function SubscriptionDialog({ draft, merchants, categories, trigger }: { draft: SubDraft; merchants: Ref[]; categories: Ref[]; trigger: "new" | "edit" | "confirm" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {trigger === "new" && <Button size="sm" onClick={() => setOpen(true)}><Plus /> Add subscription</Button>}
      {trigger === "confirm" && <Button size="sm" onClick={() => setOpen(true)}><Check /> Track</Button>}
      {trigger === "edit" && <Button variant="ghost" size="icon-sm" aria-label={`Edit ${draft.name}`} onClick={() => setOpen(true)}><Pencil /></Button>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>{open && <SubForm draft={draft} merchants={merchants} categories={categories} onDone={() => setOpen(false)} />}</DialogContent>
      </Dialog>
    </>
  );
}

function SubForm({ draft, merchants, categories, onDone }: { draft: SubDraft; merchants: Ref[]; categories: Ref[]; onDone: () => void }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(saveSubscription.bind(null, draft.id ?? null), null);
  const fe = useActionFeedback(state, onDone);
  const [interval, setInterval] = useState(draft.interval);
  return (
    <form action={action} className="grid gap-4" noValidate>
      <DialogHeader><DialogTitle>{draft.id ? "Edit subscription" : "Track subscription"}</DialogTitle>
        <DialogDescription>Renewal dates are estimated from the last charge.</DialogDescription></DialogHeader>
      <input type="hidden" name="detection" value={draft.detection ?? "manual"} />
      <input type="hidden" name="confidence" value={draft.confidence ?? ""} />
      <Field id="s-name" label="Name" error={fe.name}><Input id="s-name" name="name" defaultValue={draft.name} maxLength={80} required /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="s-amt" label="Amount" error={fe.amount}><Input id="s-amt" name="amount" inputMode="decimal" defaultValue={draft.amountPaise ? minorToInput(draft.amountPaise) : ""} required /></Field>
        <Field id="s-int" label="Billed" error={fe.interval}>
          <NativeSelect id="s-int" name="interval" value={interval} onChange={(e) => setInterval(e.target.value)}>{INTERVALS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</NativeSelect>
        </Field>
      </div>
      {interval === "custom" && <Field id="s-days" label="Every how many days" error={fe.intervalDays}><Input id="s-days" name="intervalDays" type="number" min={1} max={730} defaultValue={draft.intervalDays ?? ""} /></Field>}
      <Field id="s-last" label="Last charged on" error={fe.lastChargedOn}><Input id="s-last" name="lastChargedOn" type="date" defaultValue={draft.lastChargedOn ?? ""} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="s-mer" label="Merchant"><NativeSelect id="s-mer" name="merchantId" defaultValue={draft.merchantId ?? ""}><option value="">None</option>{merchants.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</NativeSelect></Field>
        <Field id="s-cat" label="Category"><NativeSelect id="s-cat" name="categoryId" defaultValue={draft.categoryId ?? ""}><option value="">None</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect></Field>
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Save</Button>
      </DialogFooter>
    </form>
  );
}

export function DismissButton({ name, merchantId, amountPaise, interval }: { name: string; merchantId: string | null; amountPaise: number; interval: string }) {
  const [pending, start] = useTransition();
  return <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { await runAction(dismissDetected(name, merchantId, amountPaise, interval)); })}><X /> Not a subscription</Button>;
}

export function SubscriptionMenu({ id, name, status }: { id: string; name: string; status: string }) {
  const [pending, start] = useTransition();
  const act = (p: Promise<ActionResult>) => start(async () => { await runAction(p); });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Actions for ${name}`} disabled={pending}><MoreHorizontal /></Button></DropdownMenuTrigger>
      <DropdownMenuContent>
        {status === "active" && <DropdownMenuItem onSelect={() => act(setSubscriptionStatus(id, "paused"))}><Pause /> Pause</DropdownMenuItem>}
        {status !== "active" && <DropdownMenuItem onSelect={() => act(setSubscriptionStatus(id, "active"))}><Play /> Resume</DropdownMenuItem>}
        {status !== "cancelled" && <DropdownMenuItem onSelect={() => act(setSubscriptionStatus(id, "cancelled"))}><XCircle /> Mark cancelled</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-danger focus:text-danger" onSelect={() => act(deleteSubscription(id))}><Trash2 /> Delete</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
