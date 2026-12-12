"use client";
import { Archive, ArchiveRestore, Loader2, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { CATEGORY_ICON_NAMES, CategoryIcon } from "@/components/category-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { ActionResult } from "@/server/action-result";
import { createCategory, deleteCategory, setCategoryArchived, updateCategory } from "@/server/actions/settings";
import type { CategoryRow } from "@/server/settings";
import { runAction, useActionFeedback } from "./use-action-feedback";

export function CategoriesManager({ categories }: { categories: CategoryRow[] }) {
  const [editing, setEditing] = useState<CategoryRow | "new" | null>(null);
  const [deleting, setDeleting] = useState<CategoryRow | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button size="sm" onClick={() => setEditing("new")}><Plus /> New category</Button></div>
      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {categories.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
            <CategoryIcon icon={c.icon} />
            <div className="min-w-0 flex-1">
              <p className={`truncate text-[13.5px] font-medium ${c.is_archived ? "text-muted-foreground" : ""}`}>{c.name}</p>
              <p className="text-xs text-muted-foreground">{c.is_discretionary ? "Discretionary" : "Essential"}{c.is_system ? " · Default" : ""}</p>
            </div>
            {c.is_archived && <Badge variant="neutral">Archived</Badge>}
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Actions for ${c.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onSelect={() => setEditing(c)}><Pencil /> Edit</DropdownMenuItem>
                <DropdownMenuItem disabled={pending} onSelect={() => start(async () => { await runAction(setCategoryArchived(c.id, !c.is_archived)); })}>
                  {c.is_archived ? <><ArchiveRestore /> Restore</> : <><Archive /> Archive</>}
                </DropdownMenuItem>
                {!c.is_system && <><DropdownMenuSeparator /><DropdownMenuItem className="text-danger focus:text-danger" onSelect={() => setDeleting(c)}><Trash2 /> Delete</DropdownMenuItem></>}
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        ))}
      </ul>
      <p className="text-xs text-subtle-foreground">Archived categories stay on past transactions but aren&apos;t offered for new ones. “Discretionary” marks spending the insights engine may suggest reducing.</p>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>{editing && <CategoryForm key={editing === "new" ? "new" : editing.id} category={editing === "new" ? null : editing} onDone={() => setEditing(null)} />}</DialogContent>
      </Dialog>
      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete “{deleting?.name}”?</DialogTitle>
            <DialogDescription>Its transactions become uncategorised. Archive it instead to keep history intact.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="destructive" disabled={pending} onClick={() => start(async () => { if (deleting && (await runAction(deleteCategory(deleting.id)))) setDeleting(null); })}>
              {pending && <Loader2 className="animate-spin" />} Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CategoryForm({ category, onDone }: { category: CategoryRow | null; onDone: () => void }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(category ? updateCategory.bind(null, category.id) : createCategory, null);
  const fe = useActionFeedback(state, onDone);
  return (
    <form action={action} className="grid gap-4" noValidate>
      <DialogHeader><DialogTitle>{category ? "Edit category" : "New category"}</DialogTitle></DialogHeader>
      <Field id="cat-name" label="Name" error={fe.name}><Input id="cat-name" name="name" defaultValue={category?.name ?? ""} maxLength={60} required autoFocus /></Field>
      <Field id="cat-icon" label="Icon" error={fe.icon}>
        <NativeSelect id="cat-icon" name="icon" defaultValue={category?.icon ?? "circle-dashed"}>
          {CATEGORY_ICON_NAMES.map((n) => <option key={n} value={n}>{n.replace(/-/g, " ")}</option>)}
        </NativeSelect>
      </Field>
      <label className="flex items-start gap-2.5 text-[13px]">
        <Checkbox name="isDiscretionary" defaultChecked={category?.is_discretionary ?? true} className="mt-0.5" />
        <span><span className="font-medium">Discretionary</span><span className="block text-muted-foreground">Spending you could choose to reduce (eating out, shopping).</span></span>
      </label>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Save</Button>
      </DialogFooter>
    </form>
  );
}
