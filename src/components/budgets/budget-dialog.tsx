"use client";
import { Loader2, Pencil, Plus } from "lucide-react";
import { useActionState, useState, type ReactNode } from "react";
import { useActionFeedback } from "@/components/settings/use-action-feedback";
import { minorToInput } from "@/components/transactions/format";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { ActionResult } from "@/server/action-result";
import { saveBudget } from "@/server/actions/budgets";

const THRESHOLD_OPTIONS = [50, 70, 85, 90, 100, 120];

export interface BudgetDraft {
  categoryId: string | null; // null = overall
  amountPaise: number | null;
  isRecurring: boolean;
  thresholds: number[];
  /** Fixed category (editing an existing line) vs choosable (new budget). */
  locked: boolean;
  name?: string;
}

export function BudgetDialogButton({ month, monthLabel, categories, draft, suggestion, children, variant = "secondary", size = "sm", iconOnly }: {
  month: string; // YYYY-MM
  monthLabel: string;
  categories: { id: string; name: string }[];
  draft: BudgetDraft;
  suggestion?: number | null;
  children?: ReactNode;
  variant?: "default" | "secondary" | "ghost";
  size?: "sm" | "icon-sm";
  iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)} aria-label={iconOnly ? `Edit ${draft.name ?? "budget"}` : undefined}>
        {iconOnly ? <Pencil /> : children ?? <><Plus /> New budget</>}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          {open && <BudgetForm month={month} monthLabel={monthLabel} categories={categories} draft={draft} suggestion={suggestion ?? null} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function BudgetForm({ month, monthLabel, categories, draft, suggestion, onDone }: {
  month: string; monthLabel: string; categories: { id: string; name: string }[]; draft: BudgetDraft; suggestion: number | null; onDone: () => void;
}) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(saveBudget, null);
  const fe = useActionFeedback(state, onDone);
  const [amount, setAmount] = useState(draft.amountPaise ? minorToInput(draft.amountPaise) : "");
  const editing = draft.locked && draft.amountPaise !== null;
  return (
    <form action={action} className="grid gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>{editing ? `Edit ${draft.name ?? "budget"}` : draft.locked ? `Budget for ${draft.name}` : "New budget"}</DialogTitle>
        <DialogDescription>Applies from {monthLabel}. Budgets track net spend (refunds deducted).</DialogDescription>
      </DialogHeader>
      <input type="hidden" name="month" value={month} />
      {draft.locked ? (
        <input type="hidden" name="categoryId" value={draft.categoryId ?? ""} />
      ) : (
        <Field id="b-cat" label="Applies to" error={fe.categoryId}>
          <NativeSelect id="b-cat" name="categoryId" defaultValue={draft.categoryId ?? ""}>
            <option value="">All spending (monthly budget)</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </NativeSelect>
        </Field>
      )}
      <Field id="b-amount" label="Monthly amount" error={fe.amount}
        hint={suggestion ? (
          <>Your average over the last 3 months:{" "}
            <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => setAmount(minorToInput(suggestion))}>
              {minorToInput(suggestion)}
            </button>
          </>
        ) : undefined}>
        <Input id="b-amount" name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 15000" required autoFocus aria-invalid={!!fe.amount} />
      </Field>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Alert me at</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {THRESHOLD_OPTIONS.map((t) => (
            <label key={t} className="flex items-center gap-2 text-[13px]">
              <Checkbox name="thresholds" value={t} defaultChecked={draft.thresholds.includes(t)} /> {t}%
            </label>
          ))}
        </div>
        {fe.thresholds && <p className="text-xs text-danger">{fe.thresholds}</p>}
      </fieldset>
      <label className="flex items-start gap-2.5 text-[13px]">
        <Checkbox name="isRecurring" defaultChecked={draft.isRecurring} className="mt-0.5" />
        <span>Repeat every month<span className="block text-xs text-muted-foreground">Carries forward until you change it. Untick to set it for {monthLabel} only.</span></span>
      </label>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Save budget</Button>
      </DialogFooter>
    </form>
  );
}
