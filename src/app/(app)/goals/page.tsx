import { PiggyBank } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { fmtDay, fmtMonth } from "@/components/analytics/helpers";
import { EmptyState } from "@/components/empty-state";
import { ContributeDialog, GoalMenu, NewGoalDialog } from "@/components/goals/goal-client";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney } from "@/lib/money";
import { getGoals } from "@/server/goals";

export const metadata: Metadata = { title: "Savings goals" };

async function Content() {
  const d = await getGoals();
  const m = (v: number) => formatMoney(v, d.profile.currency, { decimals: false });
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><NewGoalDialog categories={d.categories} merchants={d.merchants} /></div>
      {d.active.length === 0 ? (
        <Card><EmptyState icon={PiggyBank} title="No active goals">Set a target and fund it with amounts you set aside, or by spending less than usual in a category.</EmptyState></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {d.active.map((g) => {
            const p = g.progress;
            const pct = Math.min(100, Math.round(p.ratio * 100));
            return (
              <Card key={g.id} className="p-5">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <h2 className="font-semibold">{g.name}</h2>
                    <p className="text-xs text-muted-foreground">{g.tracking_method === "manual" ? "Amounts set aside" : `Spending less · ${g.scope}`}{g.target_date ? ` · by ${fmtDay(g.target_date)}` : ""}</p>
                  </div>
                  {p.achieved && <Badge variant="success">Target reached</Badge>}
                  <GoalMenu id={g.id} name={g.name} status={g.status} />
                </div>
                <p className="mt-4 text-2xl font-semibold tabular">{m(p.saved)} <span className="text-sm font-normal text-muted-foreground">of {m(p.target)}</span></p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${g.name} progress`}>
                  <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div><dt className="text-muted-foreground">Remaining</dt><dd className="tabular">{m(p.remaining)}</dd></div>
                  <div><dt className="text-muted-foreground">Monthly pace</dt><dd className="tabular">{p.monthlyPace != null ? m(p.monthlyPace) : "After first month"}</dd></div>
                  {p.neededPerMonth != null && <div><dt className="text-muted-foreground">Needed per month</dt><dd className="tabular">{m(p.neededPerMonth)}</dd></div>}
                  {p.estimatedCompletion && <div><dt className="text-muted-foreground">At this pace</dt><dd>{fmtMonth(p.estimatedCompletion, true)}</dd></div>}
                </dl>
                {g.tracking_method === "spending_reduction" && g.baseline_monthly_paise != null && (
                  <div className="mt-3 rounded-lg bg-muted/50 p-3 text-xs">
                    <p className="text-muted-foreground">Usual spend {m(g.baseline_monthly_paise)}/month (avg of {fmtMonth(g.baseline_start!)}–{fmtMonth(g.baseline_end!)}).</p>
                    {g.measured.length === 0 ? <p className="mt-1">Measured savings appear after your first complete month.</p> : (
                      <ul className="mt-1 space-y-0.5 tabular">{g.measured.slice(-4).map((r) => <li key={r.month}>{fmtMonth(r.month, true)}: spent {m(r.net)} → saved {m(r.reduction)}</li>)}</ul>
                    )}
                  </div>
                )}
                {g.tracking_method === "manual" && <div className="mt-4"><ContributeDialog goalId={g.id} name={g.name} today={d.today} /></div>}
              </Card>
            );
          })}
        </div>
      )}
      {d.done.length > 0 && (
        <Card>
          <CardHeader><div><CardTitle>Achieved and archived</CardTitle><CardDescription>Reopen a goal to keep tracking it</CardDescription></div></CardHeader>
          <ul className="divide-y divide-border">
            {d.done.map((g) => (
              <li key={g.id} className="flex items-center gap-3 px-5 py-2.5">
                <p className="min-w-0 flex-1 text-[13.5px]">{g.name} <span className="text-muted-foreground tabular">· {m(g.progress.saved)} of {m(g.target_paise)}</span></p>
                <Badge variant={g.status === "achieved" ? "success" : "neutral"} className="capitalize">{g.status}</Badge>
                <GoalMenu id={g.id} name={g.name} status={g.status} />
              </li>
            ))}
          </ul>
        </Card>
      )}
      <p className="text-xs text-subtle-foreground">Measured savings compare complete months with your usual spend. They are actual reductions, unlike the potential savings shown in Insights.</p>
    </div>
  );
}

export default function GoalsPage() {
  return (
    <>
      <PageHeader title="Savings goals" description="Goals funded by spending less, without tracking income." />
      <Suspense fallback={<div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-64 rounded-xl" /><Skeleton className="h-64 rounded-xl" /></div>}>
        <Content />
      </Suspense>
    </>
  );
}
