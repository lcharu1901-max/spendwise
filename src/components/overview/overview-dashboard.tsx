import { InboxIcon, PlusIcon, ReceiptTextIcon, StoreIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { OverviewData } from "@/lib/analytics/overview";
import { formatMoney } from "@/lib/money";
import { BudgetCard } from "./budget-card";
import { SpendDelta } from "./delta";
import { RankedList } from "./ranked-list";
import { RecentTransactions } from "./recent-transactions";
import { StatTile } from "./stat-tile";
import { TrendChart } from "./trend-chart";

const SO_FAR = <Badge variant="outline">So far</Badge>;

export function OverviewDashboard({ data, filterError }: { data: OverviewData; filterError?: string }) {
  const c = data.currency;
  const money = (v: number) => formatMoney(v, c, { decimals: false });
  const m = data.thisMonth;
  const prevMonthName = new Intl.DateTimeFormat("en-IN", { month: "long", timeZone: data.timezone })
    .format(new Date(data.sixMonthTrend.at(-2)!.month + "-15T00:00:00Z"));

  if (!data.hasAnyData) {
    return (
      <Card>
        <EmptyState
          icon={ReceiptTextIcon}
          title="No transactions yet"
          className="py-20"
          action={
            <Button asChild size="sm">
              <Link href="/transactions"><PlusIcon /> Add your first expense</Link>
            </Button>
          }
        >
          Add expenses manually, import a bank statement, or connect Gmail. Your dashboard fills in as soon as there is data.
        </EmptyState>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4 animate-in fade-in-0 duration-500">
      {filterError && (
        <p role="alert" className="rounded-lg border border-warning/25 bg-warning-soft px-3 py-2 text-[13px] text-warning">
          {filterError} Showing this month instead.
        </p>
      )}

      {/* Hero + budget */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="relative overflow-hidden p-5 sm:p-6 lg:col-span-2">
          <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 size-72 rounded-full bg-primary/[0.07] blur-3xl" />
          <div className="relative flex flex-col gap-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] text-muted-foreground">Spent this month</p>
              {m.isPartial && <Badge variant="outline">{m.progressLabel}</Badge>}
            </div>
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
              <p className="text-[40px] font-semibold leading-none sm:text-5xl tracking-tight">{money(m.current.net)}</p>
              <SpendDelta comparison={m.comparison} className="mb-1" />
            </div>
            <p className="text-[13px] text-muted-foreground">
              vs{" "}
              <span className="font-medium text-foreground">{money(m.previous.net)}</span>{" "}
              {m.isPartial
                ? m.clamped ? `in all of ${prevMonthName} (a shorter month)` : `in the same ${m.progressLabel?.split(" of ")[0]} days of ${prevMonthName}`
                : `in ${prevMonthName}`}
              {m.isPartial && " · comparison is provisional until the month ends"}
            </p>
            <dl className="grid grid-cols-2 gap-4 border-t border-border pt-5 sm:grid-cols-4">
              <div>
                <dt className="text-xs text-muted-foreground">Spent</dt>
                <dd className="mt-1 text-sm font-medium tabular">{money(m.current.gross)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Refunds</dt>
                <dd className="mt-1 text-sm font-medium tabular">{m.current.refunds ? `−${money(m.current.refunds)}` : "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Daily average</dt>
                <dd className="mt-1 text-sm font-medium tabular">{money(data.dailyAverage.thisMonth)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground" title="Spend so far plus the remaining days at your trailing 28-day daily average. Estimate only.">Month-end estimate</dt>
                <dd className="mt-1 text-sm font-medium tabular">
                  {data.projection ? (data.projection.reliable ? money(data.projection.monthEnd) : <span className="font-normal text-muted-foreground">Too early</span>) : "—"}
                </dd>
              </div>
            </dl>
          </div>
        </Card>
        <BudgetCard data={data} currency={c} />
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatTile label="Last month" value={money(data.lastMonth.net)} footnote={`${data.lastMonth.expenseCount} expenses`} />
        <StatTile
          label="This week"
          value={money(data.thisWeek.current.net)}
          badge={data.thisWeek.isPartial ? SO_FAR : undefined}
          delta={<SpendDelta comparison={data.thisWeek.comparison} />}
          footnote={data.thisWeek.isPartial ? "vs same days last week" : "vs previous week"}
        />
        <StatTile label="Last week" value={money(data.lastWeek.net)} footnote={`${data.lastWeek.expenseCount} expenses`} />
        <StatTile
          label="Daily average"
          value={money(data.thisWeek.comparison.currentDailyAverage)}
          footnote={`this week · ${money(data.thisWeek.comparison.previousDailyAverage)} last week`}
        />
      </div>

      {/* Trend + platforms */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="flex flex-col lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Six-month trend</CardTitle>
              <CardDescription>Net spend per month, refunds deducted</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col pt-2">
            <TrendChart data={data.sixMonthTrend} currency={c} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Top platforms</CardTitle>
              <CardDescription>{data.filter.label}</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {data.topPlatforms.length ? (
              <RankedList rows={data.topPlatforms} currency={c} variant="platform" limit={5} />
            ) : (
              <EmptyState icon={StoreIcon} title="No platform spending" className="py-8">Nothing with a merchant in this period.</EmptyState>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Categories + recent */}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Spending by category</CardTitle>
              <CardDescription>
                {data.filter.label} · {money(data.filter.totals.net)} net
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {data.categories.length ? (
              <RankedList rows={data.categories} currency={c} variant="category" />
            ) : (
              <EmptyState icon={InboxIcon} title="No spending in this period" className="py-8" />
            )}
          </CardContent>
        </Card>
        <Card className="lg:col-span-3">
          <CardHeader>
            <div>
              <CardTitle>Recent transactions</CardTitle>
              <CardDescription>{data.filter.label}</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm" className="-mr-2 -mt-1">
              <Link href="/transactions">View all</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {data.recent.length ? (
              <RecentTransactions rows={data.recent} currency={c} timezone={data.timezone} />
            ) : (
              <EmptyState icon={InboxIcon} title="No transactions in this period" className="py-8" />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy aria-label="Loading overview">
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="h-[250px] animate-pulse rounded-xl border border-border bg-card lg:col-span-2" />
        <div className="h-[250px] animate-pulse rounded-xl border border-border bg-card" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-[124px] animate-pulse rounded-xl border border-border bg-card" />)}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="h-[340px] animate-pulse rounded-xl border border-border bg-card lg:col-span-2" />
        <div className="h-[340px] animate-pulse rounded-xl border border-border bg-card" />
      </div>
    </div>
  );
}
