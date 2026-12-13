import { Repeat, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { fmtDay } from "@/components/analytics/helpers";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { StatTile } from "@/components/overview/stat-tile";
import { DismissButton, SubscriptionDialog, SubscriptionMenu } from "@/components/subscriptions/subscription-client";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney } from "@/lib/money";
import { getSubscriptions } from "@/server/subscriptions";

export const metadata: Metadata = { title: "Subscriptions" };
const LABEL: Record<string, string> = { weekly: "weekly", monthly: "monthly", quarterly: "every 3 months", semiannual: "every 6 months", annual: "yearly", custom: "custom" };

async function Content() {
  const d = await getSubscriptions();
  const m = (v: number) => formatMoney(v, d.profile.currency, { decimals: false });
  const next = d.active.find((s) => s.next && s.next >= d.today);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Per month" value={m(d.monthlyTotal)} footnote="Active subscriptions, monthly equivalent" />
        <StatTile label="Per year" value={m(d.monthlyTotal * 12)} footnote="At current prices" />
        <StatTile label="Active" value={String(d.active.length)} footnote={d.detected.length ? `${d.detected.length} more detected` : "Tracked by you"} />
        <StatTile label="Next renewal" value={next ? fmtDay(next.next!) : "—"} footnote={next ? `${next.name} · ${m(next.amount_paise)} (estimated)` : "No upcoming renewals"} />
      </div>

      {d.detected.length > 0 && (
        <Card>
          <CardHeader><div><CardTitle className="flex items-center gap-2"><Sparkles className="size-4 text-primary" /> Detected recurring charges</CardTitle>
            <CardDescription>Found from regular charges in your transactions. Confirm the ones that are subscriptions.</CardDescription></div></CardHeader>
          <ul className="divide-y divide-border">
            {d.detected.map((s) => (
              <li key={s.key} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium">{s.name}</p>
                  <p className="text-xs text-muted-foreground tabular">{m(s.amountPaise)} {LABEL[s.interval]} · {s.charges} charges since {fmtDay(s.firstChargedOn)}{s.priceChanged ? " · price changed" : ""} · {Math.round(s.confidence * 100)}% match</p>
                </div>
                <SubscriptionDialog trigger="confirm" merchants={d.merchants} categories={d.categories}
                  draft={{ name: s.name, amountPaise: s.amountPaise, interval: s.interval, lastChargedOn: s.lastChargedOn, merchantId: s.merchantId, categoryId: s.categoryId, detection: "auto", confidence: s.confidence }} />
                <DismissButton name={s.name} merchantId={s.merchantId} amountPaise={s.amountPaise} interval={s.interval} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div><CardTitle>Your subscriptions</CardTitle><CardDescription>Sorted by next estimated renewal</CardDescription></div>
          <SubscriptionDialog trigger="new" merchants={d.merchants} categories={d.categories} draft={{ name: "", amountPaise: null, interval: "monthly" }} />
        </CardHeader>
        {d.active.length === 0 ? (
          <EmptyState icon={Repeat} title="No subscriptions tracked">Confirm a detected charge above or add one yourself.</EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {d.active.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium">{s.name}</p>
                  <p className="text-xs text-muted-foreground tabular">
                    {m(s.amount_paise)} {LABEL[s.billing_interval]}{s.billing_interval !== "monthly" ? ` (${m(s.monthly)}/month)` : ""}
                    {s.lastSeen ? ` · last charged ${fmtDay(s.lastSeen)}` : ""}
                  </p>
                  {s.renewal.state === "overdue" && s.lastSeen && (
                    <p className="mt-0.5 text-xs text-warning">No charge seen since {fmtDay(s.lastSeen)}. It may have been cancelled, paused or billed differently.</p>
                  )}
                </div>
                {s.next && (
                  <Badge variant={s.renewal.state === "upcoming" || s.renewal.state === "due" ? "warning" : "neutral"}>
                    {s.renewal.state === "due" ? "Due today" : s.renewal.state === "overdue" ? `Expected ${fmtDay(s.next)}` : `Renews ${fmtDay(s.next)}`}
                  </Badge>
                )}
                <SubscriptionDialog trigger="edit" merchants={d.merchants} categories={d.categories}
                  draft={{ id: s.id, name: s.name, amountPaise: s.amount_paise, interval: s.billing_interval, intervalDays: s.interval_days, lastChargedOn: s.lastSeen, merchantId: s.merchant_id, categoryId: s.category_id }} />
                <SubscriptionMenu id={s.id} name={s.name} status={s.status} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      {d.inactive.length > 0 && (
        <Card>
          <CardHeader><div><CardTitle>Paused and cancelled</CardTitle></div></CardHeader>
          <ul className="divide-y divide-border">
            {d.inactive.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-5 py-2.5">
                <p className="min-w-0 flex-1 text-[13.5px] text-muted-foreground">{s.name} · {m(s.amount_paise)} {LABEL[s.billing_interval]}</p>
                <Badge variant="neutral" className="capitalize">{s.status}</Badge>
                <SubscriptionMenu id={s.id} name={s.name} status={s.status} />
              </li>
            ))}
          </ul>
        </Card>
      )}
      <p className="text-xs text-subtle-foreground">SpendWise sees charges, not usage, so it never labels a subscription as unused. Renewal dates are estimates.</p>
    </div>
  );
}

export default function SubscriptionsPage() {
  return (
    <>
      <PageHeader title="Subscriptions" description="Recurring charges, what they cost per month and when they renew." />
      <Suspense fallback={<div className="space-y-4"><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div><Skeleton className="h-64 rounded-xl" /></div>}>
        <Content />
      </Suspense>
    </>
  );
}
