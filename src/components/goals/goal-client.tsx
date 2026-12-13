"use client";
import { Archive, CheckCircle2, Loader2, MoreHorizontal, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { runAction, useActionFeedback } from "@/components/settings/use-action-feedback";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { ActionResult } from "@/server/action-result";
import { addContribution, createGoal, deleteGoal, setGoalStatus } from "@/server/actions/goals";

type Ref = { id: string; name: string };

export function NewGoalDialog({ categories, merchants }: { categories: Ref[]; merchants: Ref[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}><Plus /> New goal</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>{open && <GoalForm categories={categories} merchants={merchants} onDone={() => setOpen(false)} />}</DialogContent>
      </Dialog>
    </>
  );
}

function GoalForm({ categories, merchants, onDone }: { categories: Ref[]; merchants: Ref[]; onDone: () => void }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(createGoal, null);
  const fe = useActionFeedback(state, onDone);
  const [method, setMethod] = useState("manual");
  return (
    <form action={action} className="grid gap-4" noValidate>
      <DialogHeader><DialogTitle>New savings goal</DialogTitle>
        <DialogDescription>SpendWise doesn&apos;t track income, so progress comes from amounts you set aside or from spending less.</DialogDescription></DialogHeader>
      <Field id="g-name" label="Goal" error={fe.name}><Input id="g-name" name="name" placeholder="e.g. Goa trip" maxLength={80} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="g-target" label="Target amount" error={fe.target}><Input id="g-target" name="target" inputMode="decimal" /></Field>
        <Field id="g-date" label="Target date (optional)" error={fe.targetDate}><Input id="g-date" name="targetDate" type="date" /></Field>
      </div>
      <Field id="g-method" label="Track progress by">
        <NativeSelect id="g-method" name="method" value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="manual">Amounts I set aside</option>
          <option value="spending_reduction">Spending less than my usual</option>
        </NativeSelect>
      </Field>
      {method === "spending_reduction" && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field id="g-cat" label="Category" error={fe.categoryId}><NativeSelect id="g-cat" name="categoryId"><option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect></Field>
            <Field id="g-mer" label="Merchant"><NativeSelect id="g-mer" name="merchantId"><option value="">All merchants</option>{merchants.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</NativeSelect></Field>
          </div>
          <p className="text-xs text-muted-foreground">Your usual is the average of the last 3 complete months. Each complete month you spend below it counts toward the goal.</p>
        </>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Create goal</Button>
      </DialogFooter>
    </form>
  );
}

export function ContributeDialog({ goalId, name, today }: { goalId: string; name: string; today: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}><Plus /> Add amount</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>{open && <ContributeForm goalId={goalId} name={name} today={today} onDone={() => setOpen(false)} />}</DialogContent>
      </Dialog>
    </>
  );
}

function ContributeForm({ goalId, name, today, onDone }: { goalId: string; name: string; today: string; onDone: () => void }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(addContribution.bind(null, goalId), null);
  const fe = useActionFeedback(state, onDone);
  return (
    <form action={action} className="grid gap-4" noValidate>
      <DialogHeader><DialogTitle>Add to {name}</DialogTitle><DialogDescription>Record an amount you set aside for this goal.</DialogDescription></DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <Field id="c-amt" label="Amount" error={fe.amount}><Input id="c-amt" name="amount" inputMode="decimal" autoFocus /></Field>
        <Field id="c-on" label="Date" error={fe.on}><Input id="c-on" name="on" type="date" defaultValue={today} max={today} /></Field>
      </div>
      <Field id="c-note" label="Note (optional)" error={fe.note}><Input id="c-note" name="note" maxLength={500} /></Field>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Add</Button>
      </DialogFooter>
    </form>
  );
}

export function GoalMenu({ id, name, status }: { id: string; name: string; status: string }) {
  const [pending, start] = useTransition();
  const act = (p: Promise<ActionResult>) => start(async () => { await runAction(p); });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Actions for ${name}`} disabled={pending}><MoreHorizontal /></Button></DropdownMenuTrigger>
      <DropdownMenuContent>
        {status === "active" ? (
          <>
            <DropdownMenuItem onSelect={() => act(setGoalStatus(id, "achieved"))}><CheckCircle2 /> Mark achieved</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => act(setGoalStatus(id, "archived"))}><Archive /> Archive</DropdownMenuItem>
          </>
        ) : <DropdownMenuItem onSelect={() => act(setGoalStatus(id, "active"))}><RotateCcw /> Reopen</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-danger focus:text-danger" onSelect={() => { if (confirm(`Delete "${name}" and its history?`)) act(deleteGoal(id)); }}><Trash2 /> Delete</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
