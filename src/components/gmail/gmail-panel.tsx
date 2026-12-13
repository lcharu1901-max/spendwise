"use client";
import { CheckCircle2, Inbox, Loader2, Mail, RefreshCw, ShieldCheck, TriangleAlert, Unplug } from "lucide-react";
import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { runAction, useActionFeedback } from "@/components/settings/use-action-feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/server/action-result";
import { disconnectGmail, setGmailAutoSync, setGmailThresholds, syncGmailNow } from "@/server/actions/gmail";
import type { getGmailSettings } from "@/server/gmail/status";

type Data = Awaited<ReturnType<typeof getGmailSettings>>;

const ERRORS: Record<string, string> = {
  denied: "Google access was not granted.", state: "The sign-in link expired or didn't match. Try again.",
  scope: "Read-only Gmail access wasn't granted, so nothing was connected.", no_refresh: "Google didn't return long-term access. Remove SpendWise at myaccount.google.com/permissions and connect again.",
  exchange: "Couldn't complete the Google sign-in. Try again.", rate_limited: "Too many connection attempts. Try again in an hour.", not_configured: "Gmail isn't configured on this server yet (see docs/CONFIGURATION.md).",
};
const STATUS = {
  active: { label: "Connected", variant: "success" }, error: { label: "Last sync failed", variant: "warning" },
  needs_reauth: { label: "Reconnect needed", variant: "danger" }, revoked: { label: "Disconnected", variant: "neutral" },
} as const;

export function GmailPanel({ d, error, connected }: { d: Data; error?: string; connected?: boolean }) {
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const c = d.connection;
  const active = c && c.status !== "revoked";
  const fmt = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: d.timezone }).format(new Date(iso));

  return (
    <div className="space-y-4">
      {error && ERRORS[error] && <p role="alert" className="flex items-center gap-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger"><TriangleAlert className="size-4" /> {ERRORS[error]}</p>}
      {connected && <p role="status" className="flex items-center gap-2 rounded-lg border border-success/30 bg-success-soft px-3 py-2 text-[13px] text-success"><CheckCircle2 className="size-4" /> Gmail connected. The first sync is running in the background.</p>}

      <section className="rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex gap-3">
            <span className="grid size-9 place-items-center rounded-lg border border-border bg-muted/50 text-muted-foreground"><Mail className="size-4" /></span>
            <div>
              <p className="text-sm font-medium">{active ? c.google_email : "Gmail"}</p>
              <p className="text-xs text-muted-foreground">
                {active ? (c.last_synced_at ? `Last synced ${fmt(c.last_synced_at)}` : "Not synced yet") : "Pick up bank alerts, UPI payments, orders and receipts automatically."}
              </p>
            </div>
          </div>
          {c && <Badge variant={STATUS[c.status as keyof typeof STATUS]?.variant ?? "neutral"}>{STATUS[c.status as keyof typeof STATUS]?.label ?? c.status}</Badge>}
        </div>
        {c?.last_error && active && <p className="mt-3 text-xs text-warning">{c.last_error}</p>}

        <div className="mt-4 flex flex-wrap gap-2">
          {!active || c.status === "needs_reauth" ? (
            d.configured
              ? <Button asChild><a href="/api/gmail/oauth/start">{c?.status === "needs_reauth" ? "Reconnect Gmail" : "Connect Gmail"}</a></Button>
              : <Button disabled>Connect Gmail</Button>
          ) : (
            <>
              <Button disabled={pending} onClick={() => start(async () => { await runAction(syncGmailNow()); })}>
                {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync now
              </Button>
              <Button variant="ghost" onClick={() => setConfirm(true)}><Unplug /> Disconnect</Button>
            </>
          )}
          {d.pendingReview > 0 && <Button asChild variant="secondary"><Link href="/transactions/review"><Inbox /> Review {d.pendingReview}</Link></Button>}
        </div>
        {active && (
          <label className="mt-4 flex items-center gap-2 text-[13px]">
            <Checkbox defaultChecked={c.auto_sync_enabled} onChange={(e) => { const v = e.currentTarget.checked; start(async () => { await runAction(setGmailAutoSync(v)); }); }} />
            Sync automatically in the background (every few hours)
          </label>
        )}
        {!d.configured && <p className="mt-3 text-xs text-muted-foreground">An administrator must add Google OAuth credentials first (docs/CONFIGURATION.md).</p>}
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <p className="flex items-center gap-2 text-sm font-medium"><ShieldCheck className="size-4 text-success" /> Privacy</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] text-muted-foreground">
          <li>Read-only access (<code className="text-xs">gmail.readonly</code>). SpendWise can’t send, change or delete email.</li>
          <li>Email bodies are never stored. Only the extracted amount, date, merchant and reference are kept, plus the subject for items you review.</li>
          <li>Google tokens are encrypted at rest and used only on the server.</li>
          <li>An order confirmation, payment notice and bank alert for one purchase become one transaction with three pieces of evidence.</li>
        </ul>
      </section>

      <Thresholds d={d} />

      {d.history.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-border bg-card">
          <p className="px-5 pt-4 text-sm font-medium">Sync history</p>
          <div className="overflow-x-auto">
            <table className="mt-2 w-full min-w-[560px] text-[13px]">
              <thead className="text-left text-xs text-muted-foreground"><tr className="border-b border-border">
                <th className="px-5 py-2 font-medium">Started</th><th className="px-2 py-2 font-medium">Type</th><th className="px-2 py-2 font-medium">Result</th>
                <th className="px-2 py-2 text-right font-medium">Emails</th><th className="px-2 py-2 text-right font-medium">Added</th><th className="px-2 py-2 text-right font-medium">Matched</th><th className="px-5 py-2 text-right font-medium">Review</th>
              </tr></thead>
              <tbody className="divide-y divide-border">
                {d.history.map((h) => (
                  <tr key={h.id}>
                    <td className="px-5 py-2">{fmt(h.started_at)}</td><td className="px-2 py-2 capitalize">{h.trigger}</td>
                    <td className="px-2 py-2"><Badge variant={h.status === "succeeded" ? "success" : h.status === "failed" ? "danger" : h.status === "running" ? "default" : "warning"}>{h.status}</Badge></td>
                    <td className="px-2 py-2 text-right tabular">{h.messages_scanned}</td><td className="px-2 py-2 text-right tabular">{h.transactions_created}</td>
                    <td className="px-2 py-2 text-right tabular">{h.evidence_merged}</td><td className="px-5 py-2 text-right tabular">{h.sent_to_review}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent>
          <DialogHeader><DialogTitle>Disconnect Gmail?</DialogTitle>
            <DialogDescription>SpendWise revokes its Google access and deletes the stored tokens. Transactions already imported stay.</DialogDescription></DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
            <Button variant="destructive" disabled={pending} onClick={() => start(async () => { if (await runAction(disconnectGmail())) setConfirm(false); })}>{pending && <Loader2 className="animate-spin" />} Disconnect</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Thresholds({ d }: { d: Data }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(setGmailThresholds, null);
  const fe = useActionFeedback(state);
  return (
    <form action={action} className="rounded-xl border border-border bg-card p-5">
      <p className="text-sm font-medium">Confidence thresholds</p>
      <p className="mt-1 text-xs text-muted-foreground">Emails at or above auto-save become transactions; between the two go to your review queue; below are ignored. Emails from unrecognised senders always need review.</p>
      <div className="mt-3 grid max-w-md grid-cols-2 gap-3">
        <Field id="t-auto" label="Auto-save at (%)" error={fe.autoSave}><Input id="t-auto" name="autoSave" type="number" min={50} max={100} defaultValue={Math.round(d.thresholds.autoSave * 100)} /></Field>
        <Field id="t-rev" label="Review from (%)" error={fe.review}><Input id="t-rev" name="review" type="number" min={10} max={100} defaultValue={Math.round(d.thresholds.review * 100)} /></Field>
      </div>
      <Button type="submit" size="sm" variant="secondary" className="mt-3" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Save</Button>
    </form>
  );
}
