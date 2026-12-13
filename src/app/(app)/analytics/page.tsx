import { BarChart3 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChangeBadge } from "@/components/analytics/change-badge";
import { categoryRows, fmtDay, fmtMonth } from "@/components/analytics/helpers";
import { PeriodBars } from "@/components/analytics/period-bars";
import { WeekdayChart } from "@/components/analytics/weekday-chart";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { RankedList } from "@/components/overview/ranked-list";
import { StatTile } from "@/components/overview/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { PeriodPoint } from "@/lib/analytics/periodic";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";
import { getAnalytics, getHeatmap, type AnalyticsView } from "@/server/analytics";
import { HeatmapGrid } from "@/components/analytics/heatmap-grid";

export const metadata: Metadata = { title: "Analytics" };

function PeriodTable({ rows, currency, granularity }: { rows: PeriodPoint[]; currency: CurrencyCode; granularity: "week" | "month" }) {
  const name = (p: PeriodPoint) => (granularity === "week" ? `${fmtDay(p.start)} – ${fmtDay(p.end)}` : fmtMonth(p.start, true));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] text-[13px]">
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="border-b border-border">
            <th className="px-5 py-2 font-medium">{granularity === "week" ? "Week" : "Month"}</th>
            <th className="px-2 py-2 text-right font-medium">Spent</th>
            <th className="px-2 py-2 text-right font-medium">Refunds</th>
            <th className="px-2 py-2 text-right font-medium">Net</th>
            <th className="px-2 py-2 text-right font-medium">Per day</th>
            <th className="px-5 py-2 text-right font-medium">vs previous (per day)</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {[...rows].reverse().map((p) => (
            <tr key={p.start}>
              <td className="whitespace-nowrap px-5 py-2.5">{name(p)}{p.isPartial && <Badge variant="neutral" className="ml-2">{p.elapsedDays} of {p.days} days</Badge>}</td>
              <td className="px-2 py-2.5 text-right tabular">{formatMoney(p.gross, currency, { decimals: false })}</td>
              <td className="px-2 py-2.5 text-right tabular text-muted-foreground">{p.refunds ? `−${formatMoney(p.refunds, currency, { decimals: false })}` : "—"}</td>
              <td className="px-2 py-2.5 text-right font-medium tabular">{formatMoney(p.net, currency, { decimals: false })}</td>
              <td className="px-2 py-2.5 text-right tabular">{formatMoney(p.dailyAverage, currency, { decimals: false })}</td>
              <td className="px-5 py-2.5 text-right">
                {p.changePercent === null ? <span className="text-xs text-subtle-foreground">—</span> : <ChangeBadge percent={p.changePercent} difference={0} suffix={p.isPartial ? " so far" : ""} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function Weekly() {
  const d = await getAnalytics("weekly");
  if (d.view !== "weekly") return null;
  const cur = d.series.at(-1)!, prev = d.series.at(-2)!;
  const currency = d.profile.currency;
  const complete = d.series.filter((p) => !p.isPartial && p.expenseCount + p.refundCount > 0);
  const avgWeek = complete.length ? Math.round(complete.reduce((s, p) => s + p.net, 0) / complete.length) : null;
  if (!d.hasData) return <NoData />;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="This week" value={formatMoney(cur.net, currency, { decimals: false })} badge={<Badge variant="neutral">So far</Badge>}
          delta={cur.changePercent !== null ? <ChangeBadge percent={cur.changePercent} difference={0} suffix=" per day" /> : undefined}
          footnote={`${cur.elapsedDays} of 7 days`} />
        <StatTile label="Last week" value={formatMoney(prev.net, currency, { decimals: false })} footnote={`${prev.expenseCount} expenses`} />
        <StatTile label="Average week" value={avgWeek === null ? "—" : formatMoney(avgWeek, currency, { decimals: false })} footnote={`${complete.length} complete weeks`} />
        <StatTile label="Per day this week" value={formatMoney(cur.dailyAverage, currency, { decimals: false })} footnote={`${formatMoney(prev.dailyAverage, currency, { decimals: false })} last week`} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader><div><CardTitle>Weekly net spend</CardTitle><CardDescription>Last 12 weeks, refunds deducted. The current week is shown so far.</CardDescription></div></CardHeader>
          <CardContent><PeriodBars data={d.series} currency={currency} granularity="week" /></CardContent>
        </Card>
        <Card>
          <CardHeader><div><CardTitle>By weekday</CardTitle><CardDescription>Average net spend per weekday over the last {d.pattern.weeks} complete weeks.</CardDescription></div></CardHeader>
          <CardContent><WeekdayChart data={d.pattern.points} currency={currency} weeks={d.pattern.weeks} /></CardContent>
        </Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_1.6fr]">
        <Card>
          <CardHeader><div><CardTitle>Categories this week</CardTitle><CardDescription>Week to date. <Link className="text-primary hover:underline" href="/compare?mode=week">Compare with last week →</Link></CardDescription></div></CardHeader>
          <CardContent>{categoryRows(d.categories, d.refs).length ? <RankedList rows={categoryRows(d.categories, d.refs)} currency={currency} variant="category" limit={8} /> : <p className="text-[13px] text-muted-foreground">No spending this week yet.</p>}</CardContent>
        </Card>
        <Card className="overflow-hidden">
          <CardHeader><div><CardTitle>Week by week</CardTitle><CardDescription>Change uses spend per day, so a partial week compares fairly.</CardDescription></div></CardHeader>
          <div className="pt-3"><PeriodTable rows={d.series} currency={currency} granularity="week" /></div>
        </Card>
      </div>
    </div>
  );
}

async function Monthly() {
  const d = await getAnalytics("monthly");
  if (d.view !== "monthly") return null;
  if (!d.hasData) return <NoData />;
  const currency = d.profile.currency;
  const cur = d.series.at(-1)!, prev = d.series.at(-2)!;
  const complete = d.series.filter((p) => !p.isPartial && p.expenseCount + p.refundCount > 0);
  const avgMonth = complete.length ? Math.round(complete.reduce((s, p) => s + p.net, 0) / complete.length) : null;
  const est = cur.isPartial ? d.estimate : null;
  const catName = (k: string | null) => (k === "__other__" ? "Everything else" : k ? d.refs.categories.get(k)?.name ?? "Unknown category" : "Uncategorised");
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="This month" value={formatMoney(cur.net, currency, { decimals: false })} badge={<Badge variant="neutral">So far</Badge>}
          delta={cur.changePercent !== null ? <ChangeBadge percent={cur.changePercent} difference={0} suffix=" per day" /> : undefined} footnote={`${cur.elapsedDays} of ${cur.days} days`} />
        <StatTile label="Last month" value={formatMoney(prev.net, currency, { decimals: false })} footnote={`${formatMoney(prev.dailyAverage, currency, { decimals: false })} per day`} />
        <StatTile label="Average month" value={avgMonth === null ? "—" : formatMoney(avgMonth, currency, { decimals: false })} footnote={`${complete.length} complete months`} />
        <StatTile label="Month-end estimate" value={!est ? "—" : est.reliable ? formatMoney(est.monthEnd, currency, { decimals: false }) : "Too early"}
          footnote={est?.reliable ? `So far + ${est.remainingDays} days at your 28-day average of ${formatMoney(est.trailingDailyAverage, currency, { decimals: false })}/day. Estimate only.` : "Needs a few more weeks of history. Estimate only."} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader><div><CardTitle>Monthly net spend</CardTitle><CardDescription>Last 12 months, refunds deducted.</CardDescription></div></CardHeader>
          <CardContent><PeriodBars data={d.series} currency={currency} granularity="month" /></CardContent>
        </Card>
        <Card>
          <CardHeader><div><CardTitle>Spend per day</CardTitle><CardDescription>Fair across months of 28–31 days and the month in progress.</CardDescription></div></CardHeader>
          <CardContent><PeriodBars data={d.series} currency={currency} granularity="month" metric="dailyAverage" /></CardContent>
        </Card>
      </div>
      <Card className="overflow-hidden">
        <CardHeader><div><CardTitle>Categories by month</CardTitle><CardDescription>Net spend in the last three months.</CardDescription></div></CardHeader>
        <div className="overflow-x-auto pt-3">
          <table className="w-full min-w-[520px] text-[13px]">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-5 py-2 font-medium">Category</th>
                {d.matrixMonths.map((m) => <th key={m.start} className="px-2 py-2 text-right font-medium">{fmtMonth(m.start)}{m.isPartial && " (so far)"}</th>)}
                <th className="px-5 py-2 text-right font-medium">3-month total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {[...d.matrix.rows, ...(d.matrix.other ? [d.matrix.other] : [])].map((r) => (
                <tr key={r.key ?? "none"}>
                  <td className="px-5 py-2.5">{catName(r.key)}</td>
                  {r.values.map((v, i) => <td key={i} className={cn("px-2 py-2.5 text-right tabular", v === 0 && "text-subtle-foreground")}>{v === 0 ? "—" : formatMoney(v, currency, { decimals: false })}</td>)}
                  <td className="px-5 py-2.5 text-right font-medium tabular">{formatMoney(r.total, currency, { decimals: false })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card className="overflow-hidden">
        <CardHeader><div><CardTitle>Month by month</CardTitle><CardDescription>Change uses spend per day, so months of different lengths compare fairly.</CardDescription></div></CardHeader>
        <div className="pt-3"><PeriodTable rows={d.series} currency={currency} granularity="month" /></div>
      </Card>
    </div>
  );
}

function NoData() {
  return (
    <Card><CardContent>
      <EmptyState icon={BarChart3} title="No spending to analyse yet" action={<Button asChild variant="secondary" size="sm"><Link href="/transactions">Add transactions</Link></Button>}>
        Weekly and monthly patterns appear once you add or import transactions.
      </EmptyState>
    </CardContent></Card>
  );
}

function AnalyticsSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div>
      <Skeleton className="h-80 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}

async function Calendar() {
  const d = await getHeatmap();
  const days = d.weeks.flat().filter((c) => !c.future);
  const spendDays = days.filter((c) => c.net > 0).length;
  const m = (v: number) => formatMoney(v, d.profile.currency, { decimals: false });
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatTile label="Net spend, 26 weeks" value={m(d.total)} footnote="Days with spending, net of refunds" />
        <StatTile label="Days with spending" value={`${spendDays} of ${days.length}`} footnote={`${days.length - spendDays} no-spend days`} />
        <StatTile label="Biggest day" value={m(d.max)} footnote="Highest single-day net spend" />
      </div>
      <Card>
        <CardHeader><div><CardTitle>Spending calendar</CardTitle><CardDescription>Shades are relative to your own spending days, so one large payment doesn&apos;t hide the rest</CardDescription></div></CardHeader>
        <CardContent>{spendDays === 0 ? <EmptyState icon={BarChart3} title="No spending yet">Days you spend on will appear here.</EmptyState> : <HeatmapGrid weeks={d.weeks} weekStartsOn={d.weekStartsOn} currency={d.profile.currency} thresholds={d.thresholds} />}</CardContent>
      </Card>
    </div>
  );
}

async function View({ searchParams }: { searchParams: PageProps<"/analytics">["searchParams"] }) {
  const raw = (await searchParams).view;
  const view: AnalyticsView = raw === "monthly" || raw === "calendar" ? raw : "weekly";
  return (
    <>
      <nav aria-label="Analytics view" className="mb-5 inline-flex rounded-lg border border-border bg-card p-0.5">
        {(["weekly", "monthly", "calendar"] as const).map((v) => (
          <Link key={v} href={v === "weekly" ? "/analytics" : `/analytics?view=${v}`} scroll={false} aria-current={view === v ? "page" : undefined}
            className={cn("rounded-md px-3 py-1 text-[13px] capitalize transition-colors", view === v ? "bg-accent font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
            {v}
          </Link>
        ))}
      </nav>
      <Suspense key={view} fallback={<AnalyticsSkeleton />}>{view === "weekly" ? <Weekly /> : view === "monthly" ? <Monthly /> : <Calendar />}</Suspense>
    </>
  );
}

export default function AnalyticsPage({ searchParams }: PageProps<"/analytics">) {
  return (
    <>
      <PageHeader title="Analytics" description="Weekly and monthly patterns in your spending." />
      <Suspense fallback={<AnalyticsSkeleton />}><View searchParams={searchParams} /></Suspense>
    </>
  );
}
