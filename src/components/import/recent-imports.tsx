"use client";
import { Loader2, Undo2 } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { undoImport } from "@/server/actions/import";
import type { ImportBatchRow } from "@/server/imports";

const STATUS = {
  completed: { label: "Imported", variant: "success" },
  rolled_back: { label: "Undone", variant: "neutral" },
  failed: { label: "Failed", variant: "danger" },
  pending: { label: "In progress", variant: "warning" },
} as const;

export function RecentImports({ batches, timezone }: { batches: ImportBatchRow[]; timezone: string }) {
  const [pending, start] = useTransition();
  const fmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: timezone });
  return (
    <ul className="divide-y divide-border">
      {batches.map((b) => (
        <li key={b.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium">{b.filename ?? "Statement"}</p>
            <p className="text-xs text-muted-foreground">
              {fmt.format(new Date(b.createdAt))} · {b.rowsImported} imported{b.rowsDuplicate ? ` · ${b.rowsDuplicate} already there` : ""}{b.rowsInvalid ? ` · ${b.rowsInvalid} unreadable` : ""}
            </p>
          </div>
          <Badge variant={STATUS[b.status].variant}>{STATUS[b.status].label}</Badge>
          {b.status === "completed" && b.rowsImported > 0 && (
            <Button variant="ghost" size="sm" disabled={pending} aria-label={`Undo import of ${b.filename ?? "statement"}`}
              onClick={() => start(async () => {
                if (!window.confirm(`Remove the ${b.rowsImported} transactions imported from ${b.filename ?? "this statement"}?`)) return;
                const r = await undoImport(b.id);
                if (r.ok) toast.success(r.message ?? "Undone");
                else toast.error(r.error);
              })}>
              {pending ? <Loader2 className="animate-spin" /> : <Undo2 />} Undo
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
