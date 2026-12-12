import { ArrowRight, Info, Lightbulb, Minus, PiggyBank, Sparkles, TrendingDown, TrendingUp, TriangleAlert, CircleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { fmtDay } from "@/components/analytics/helpers";
import { SavingsCalculator } from "@/components/insights/savings-calculator";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Trend } from "@/lib/analytics/trend";
import type { Insight } from "@/lib/insights/rules";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";
import { getInsights } from "@/server/insights";

export const metadata: Metadata = { title: "Insights" };

const TREND = {
  improving: { label: "Improving", icon: TrendingDown, badge: "success", text: "Your daily average has been falling." },
  worsening: { label: "Worsening", icon: TrendingUp, badge: "danger", text: "Your daily average has been rising." },
  stable: { label: "Stable", icon: Minus, badge: "neutral", text: "No consistent rise or fall." },
  insufficient: { label: "Not enough data", icon: Info, badge: "neutral", text: "The trend needs at least 3 complete weeks of spending." },
} as const;

function TrendCard({ trend, currency }: { trend: Trend; currency: CurrencyCode }) {
  const T = TREND[trend.status];
  const max = Math.max(1, ...trend.weeks.map((w) => w.dailyAverage ?? 0));
  return (
    <Card>
      <CardHeader>
        <div><CardTitle>Spending trend</CardTitle><CardDescription>Last 4 complete weeks · average net spend per day</CardDescription></div>
        <Badge variant={T.badge}><T.icon aria-hidden /> {T.label}</Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-[13px] text-muted-foreground">
          {T.text}
          {trend.slopePercentPerWeek !== null && trend.status !== "stable" && <> About {Math.abs(Math.round(trend.slopePercentPerWeek))}% a week; {trend.consistentMoves} of {trend.totalMoves} weeks moved the same way.</>}
        </p>
        <div className="grid h-36 grid-cols-4 items-end gap-3" role="img"
          aria-label={`Daily average by week: ${trend.weeks.map((w) => `${fmtDay(w.start)} ${w.dailyAverage === null ? "no data" : formatMoney(w.dailyAverage, currency, { decimals: false })}`).join(", ")}`}>
          {trend.weeks.map((w) => (
            <div key={w.start} className="flex h-full flex-col items-center justify-end gap-1.5">
              <span className="text-[11px] tabular text-muted-foreground">{w.dailyAverage === null ? "—" : formatMoney(w.dailyAverage, currency, { compact: true })}</span>
              <div className="w-full max-w-6 rounded-t bg-chart-1" style={{ height: w.dailyAverage === null ? 2 : `${Math.max(2, (w.dailyAverage / max) * 100)}%`, opacity: w.dailyAverage === null ? 0.3 : 1 }} />
              <span className="text-[11px] text-muted-foreground">{fmtDay(w.start)}</span>
            </div>
          ))}
        </div>
        <p className="text-xs text-subtle-foreground">
          Improving or Worsening needs a change of at least 5% a week, in a consistent direction, with the later two weeks at least 10% different from the earlier two. Rent, bills and education fees are left out because they land in one week of the month. Daily averages keep a part-week at the start of your data from looking like a drop.
        </p>
      </CardContent>
    </Card>
  );
}

const SEV = {
  warning: { icon: TriangleAlert, tone: "text-danger", ring: "border-danger/30" },
  notice: { icon: CircleAlert, tone: "text-warning", ring: "border-warning/30" },
  info: { icon: Lightbulb, tone: "text-primary", ring: "border-border" },
  positive: { icon: Sparkles, tone: "text-success", ring: "border-success/30" },
} as const;

function InsightCard({ i, currency }: { i: Insight; currency: CurrencyCode }) {
  const S = SEV[i.severity];
  return (
    <Card className={cn("flex flex-col gap-3 p-5", S.ring)}>
      <div className="flex items-start gap-3">
        <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-muted/50", S.tone)}><S.icon className="size-4" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px] font-medium leading-snug">{i.title}</h3>
          <p className="mt-1 text-[13px] text-muted-foreground">{i.body}</p>
        </div>
      </div>
      {i.metrics.length > 0 && (
        <dl className="flex flex-wrap gap-x-6 gap-y-1 pl-11 text-xs">
          {i.metrics.map((m) => <div key={m.label}><dt className="text-muted-foreground">{m.label}</dt><dd className="font-medium tabular">{m.value}</dd></div>)}
        </dl>
      )}
      {i.potential && i.potential.monthly > 0 && (
        <div className="ml-11 flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
          <PiggyBank className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <p>
            <span className="font-medium">Potential saving: {formatMoney(i.potential.monthly, currency, { decimals: false })}/month</span>
            <span className="text-muted-foreground"> (≈ {formatMoney(i.potential.yearly, currency, { decimals: false })}/year) with {i.potential.assumption}. Potential, not actual.</span>
          </p>
        </div>
      )}
      {i.href && (
        <Link href={i.href} className="ml-11 inline-flex w-fit items-center gap-1 text-xs font-medium text-primary hover:underline">View transactions <ArrowRight className="size-3" /></Link>
      )}
    </Card>
  );
}

async function Content() {
  const d = await getInsights();
  const currency = d.profile.currency;
  if (!d.hasData) {
    return (
      <Card><CardContent>
        <EmptyState icon={Lightbulb} title="No insights yet" action={<Button asChild variant="secondary" size="sm"><Link href="/transactions">Add transactions</Link></Button>}>
          Insights are generated from your own transactions once there are a few weeks of spending.
        </EmptyState>
      </CardContent></Card>
    );
  }
  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <TrendCard trend={d.trend} currency={currency} />
        <section aria-labelledby="insights-h" className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 id="insights-h" className="text-sm font-medium">Observations</h2>
            <span className="text-xs text-muted-foreground">{d.insights.length} found · rule-based, from your data</span>
          </div>
          {d.insights.length === 0 ? (
            <Card><EmptyState icon={Sparkles} title="Nothing stands out right now">Insights appear when spending changes noticeably, a budget runs ahead of pace, or a pattern repeats.</EmptyState></Card>
          ) : (
            <div className="grid gap-3">{d.insights.map((i) => <InsightCard key={i.id} i={i} currency={currency} />)}</div>
          )}
        </section>
      </div>
      <Card>
        <CardHeader><div><CardTitle>Potential savings calculator</CardTitle><CardDescription>Estimate what a change in habit could save, from your own averages</CardDescription></div></CardHeader>
        <CardContent><SavingsCalculator baselines={d.baselines} currency={currency} baselineLabel={d.baselineLabel} /></CardContent>
      </Card>
    </div>
  );
}

function InsightsSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="grid gap-4 xl:grid-cols-[5fr_7fr]"><Skeleton className="h-80 rounded-xl" /><div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-32 rounded-xl" />)}</div></div>
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}

export default function InsightsPage() {
  return (
    <>
      <PageHeader title="Insights" description="Observations computed from your spending, with potential savings clearly marked as potential." />
      <Suspense fallback={<InsightsSkeleton />}><Content /></Suspense>
    </>
  );
}
