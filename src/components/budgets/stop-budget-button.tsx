"use client";
import { Loader2, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { runAction } from "@/components/settings/use-action-feedback";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { stopBudget } from "@/server/actions/budgets";

export function StopBudgetButton({ month, monthLabel, categoryId, name }: { month: string; monthLabel: string; categoryId: string | null; name: string }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${name}`} onClick={() => setOpen(true)}><Trash2 /></Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {name}?</DialogTitle>
            <DialogDescription>It stops applying from {monthLabel}. Earlier months keep their budget history.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="destructive" disabled={pending} onClick={() => start(async () => { if (await runAction(stopBudget(month, categoryId ?? ""))) setOpen(false); })}>
              {pending && <Loader2 className="animate-spin" />} Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
