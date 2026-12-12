"use client";
import { Loader2 } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { deleteTransaction } from "@/server/actions/transactions";
import type { ListRow } from "./format";

export function DeleteDialog({ txn, onOpenChange, currency }: { txn: ListRow | null; onOpenChange: (open: boolean) => void; currency: CurrencyCode }) {
  const [pending, start] = useTransition();
  const confirm = () =>
    start(async () => {
      if (!txn) return;
      const res = await deleteTransaction(txn.id);
      if (res.ok) {
        toast.success(res.message ?? "Deleted");
        onOpenChange(false);
      } else toast.error(res.error);
    });
  return (
    <Dialog open={!!txn} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete transaction?</DialogTitle>
          <DialogDescription>
            {txn && `“${txn.description}” · ${formatMoney(txn.amount_paise, currency)}. `}
            {txn?.refundedPaise ? "Its refunds stay but are unlinked. " : ""}
            This can’t be undone. To keep it but stop counting it, edit it and choose “Exclude from analytics”.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="destructive" onClick={confirm} disabled={pending}>{pending && <Loader2 className="animate-spin" />} Delete</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
