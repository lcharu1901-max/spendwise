"use client";
import { GitMerge, Loader2, MoreHorizontal, Pencil, Plus, Search, Store, Tag, Trash2, X } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { ActionResult } from "@/server/action-result";
import { addMerchantAlias, createMerchant, deleteMerchant, deleteMerchantAlias, mergeMerchants, updateMerchant } from "@/server/actions/settings";
import type { CategoryRow, MerchantRow } from "@/server/settings";
import { runAction, useActionFeedback } from "./use-action-feedback";

type Mode = { kind: "edit"; m: MerchantRow | null } | { kind: "alias"; m: MerchantRow } | { kind: "merge"; m: MerchantRow } | { kind: "delete"; m: MerchantRow };

export function MerchantsManager({ merchants, categories }: { merchants: MerchantRow[]; categories: CategoryRow[] }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [q, setQ] = useState("");
  const [pending, start] = useTransition();
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const shown = q ? merchants.filter((m) => m.name.toLowerCase().includes(q.toLowerCase()) || m.aliases.some((a) => a.pattern.includes(q.toLowerCase()))) : merchants;
  const close = () => setMode(null);

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search merchants" aria-label="Search merchants" className="pl-9" />
        </div>
        <Button size="sm" className="h-9" onClick={() => setMode({ kind: "edit", m: null })}><Plus /> New</Button>
      </div>
      {merchants.length === 0 ? (
        <EmptyState icon={Store} title="No merchants yet" className="rounded-xl border border-border bg-card">
          Merchants are created automatically from your transactions: Swiggy, Zomato, Amazon, Uber and other platforms are recognised.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {shown.map((m) => (
            <li key={m.id} className="flex items-start gap-3 px-4 py-2.5">
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-muted/50 text-muted-foreground"><Store className="size-4" /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-medium">{m.name}</p>
                <p className="text-xs text-muted-foreground">{m.default_category_id ? `Default: ${catName.get(m.default_category_id) ?? "—"}` : "No default category"}</p>
                {m.aliases.length > 0 && (
                  <ul className="mt-1.5 flex flex-wrap gap-1">
                    {m.aliases.map((a) => (
                      <li key={a.id} className="inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground">
                        <Tag className="size-3" />{a.match_type !== "contains" && `${a.match_type}: `}{a.pattern}
                        <button type="button" aria-label={`Remove alias ${a.pattern}`} disabled={pending} className="rounded hover:text-danger"
                          onClick={() => start(async () => { await runAction(deleteMerchantAlias(a.id)); })}><X className="size-3" /></button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Actions for ${m.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onSelect={() => setMode({ kind: "edit", m })}><Pencil /> Edit</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setMode({ kind: "alias", m })}><Tag /> Add matching rule</DropdownMenuItem>
                  <DropdownMenuItem disabled={merchants.length < 2} onSelect={() => setMode({ kind: "merge", m })}><GitMerge /> Merge into…</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-danger focus:text-danger" onSelect={() => setMode({ kind: "delete", m })}><Trash2 /> Delete</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ))}
          {shown.length === 0 && <li className="px-4 py-6 text-center text-[13px] text-muted-foreground">No merchants match “{q}”.</li>}
        </ul>
      )}
      <p className="text-xs text-subtle-foreground">Matching rules map raw bank text (e.g. “bundl technologies”) to a merchant. Merging keeps the old name as a rule, so future imports match automatically.</p>

      <Dialog open={!!mode} onOpenChange={(o) => !o && close()}>
        <DialogContent>
          {mode?.kind === "edit" && <MerchantForm key={mode.m?.id ?? "new"} merchant={mode.m} categories={categories} onDone={close} />}
          {mode?.kind === "alias" && <AliasForm key={mode.m.id} merchant={mode.m} onDone={close} />}
          {mode?.kind === "merge" && <MergeForm key={mode.m.id} source={mode.m} merchants={merchants} onDone={close} />}
          {mode?.kind === "delete" && (
            <>
              <DialogHeader>
                <DialogTitle>Delete “{mode.m.name}”?</DialogTitle>
                <DialogDescription>Its transactions are kept without a merchant, and its matching rules are removed. To combine duplicates, use Merge instead.</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="ghost" onClick={close}>Cancel</Button>
                <Button variant="destructive" disabled={pending} onClick={() => start(async () => { if (await runAction(deleteMerchant(mode.m.id))) close(); })}>
                  {pending && <Loader2 className="animate-spin" />} Delete
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MerchantForm({ merchant, categories, onDone }: { merchant: MerchantRow | null; categories: CategoryRow[]; onDone: () => void }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(merchant ? updateMerchant.bind(null, merchant.id) : createMerchant, null);
  const fe = useActionFeedback(state, onDone);
  return (
    <form action={action} className="grid gap-4" noValidate>
      <DialogHeader><DialogTitle>{merchant ? "Edit merchant" : "New merchant"}</DialogTitle></DialogHeader>
      <Field id="m-name" label="Name" error={fe.name}><Input id="m-name" name="name" defaultValue={merchant?.name ?? ""} maxLength={80} required autoFocus /></Field>
      <Field id="m-cat" label="Default category" error={fe.defaultCategoryId} hint="New transactions from this merchant get this category.">
        <NativeSelect id="m-cat" name="defaultCategoryId" defaultValue={merchant?.default_category_id ?? ""}>
          <option value="">None</option>
          {categories.filter((c) => !c.is_archived || c.id === merchant?.default_category_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </NativeSelect>
      </Field>
      {merchant && (
        <label className="flex items-start gap-2.5 text-[13px]">
          <Checkbox name="applyToUncategorised" className="mt-0.5" />
          <span>Also apply it to this merchant&apos;s uncategorised transactions</span>
        </label>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Save</Button>
      </DialogFooter>
    </form>
  );
}

function AliasForm({ merchant, onDone }: { merchant: MerchantRow; onDone: () => void }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(addMerchantAlias, null);
  const fe = useActionFeedback(state, onDone);
  return (
    <form action={action} className="grid gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>Matching rule for {merchant.name}</DialogTitle>
        <DialogDescription>Transactions whose description matches are assigned to {merchant.name}. Rules apply to new and imported transactions.</DialogDescription>
      </DialogHeader>
      <input type="hidden" name="merchantId" value={merchant.id} />
      <div className="grid grid-cols-[120px_1fr] gap-3">
        <Field id="a-type" label="Match">
          <NativeSelect id="a-type" name="matchType" defaultValue="contains">
            <option value="contains">Contains</option>
            <option value="prefix">Starts with</option>
            <option value="exact">Exactly</option>
          </NativeSelect>
        </Field>
        <Field id="a-pattern" label="Text" error={fe.pattern}><Input id="a-pattern" name="pattern" maxLength={200} required autoFocus placeholder="bundl technologies" /></Field>
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Add rule</Button>
      </DialogFooter>
    </form>
  );
}

function MergeForm({ source, merchants, onDone }: { source: MerchantRow; merchants: MerchantRow[]; onDone: () => void }) {
  const [target, setTarget] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Merge “{source.name}”</DialogTitle>
        <DialogDescription>All its transactions and rules move to the merchant you choose, and “{source.name}” is removed.</DialogDescription>
      </DialogHeader>
      <Field id="merge-target" label="Merge into">
        <NativeSelect id="merge-target" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Choose a merchant</option>
          {merchants.filter((m) => m.id !== source.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </NativeSelect>
      </Field>
      <DialogFooter>
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
        <Button disabled={!target || pending} onClick={() => start(async () => { if (await runAction(mergeMerchants(source.id, target))) onDone(); })}>
          {pending && <Loader2 className="animate-spin" />} Merge
        </Button>
      </DialogFooter>
    </div>
  );
}
