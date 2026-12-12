import { Store } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChangeBadge } from "@/components/analytics/change-badge";
import { fmtMonth } from "@/components/analytics/helpers";
import { Sparkline } from "@/components/analytics/sparkline";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { PeriodFilter } from "@/components/overview/period-filter";
import { StatTile } from "@/components/overview/stat-tile";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney } from "@/lib/money";
import { getPlatforms } from "@/server/analytics";

export const metadata: Metadata = { title: "Platforms" };

const pct = (v: number | null) => (v === null ? "—" : v > 0 && v < 0.01 ? "<1%" : `${Math.round(v * 100)}%`);

async function Content({ searchParams }: { searchParams: PageProps<"/platforms">["searchParams"] }) {
  const { profile, refs, filter, summary, trendMonths } = await getPlatforms(await searchParams);
  const currency = profile.currency;
  const rows = summary.rows.filter((r) => r.net !== 0 || r.gross !== 0);
  const top = rows.find((r) => r.key !== null);
  const max = Math.max(...rows.map((r) => r.net), 1);
  const trendLabel = `${fmtMonth(trendMonths[0]!.toISOString().slice(0, 10))}–now`;

  if (!rows.length) {
    return (
      <Card><CardContent>
        <EmptyState icon={Store} title={`No spending ${filter.label.toLowerCase()}`} action={<Button asChild variant="secondary" size="sm"><Link href="/transactions">Go to transactions</Link></Button>}>
          Platforms such as Swiggy, Zomato, Amazon and Uber are detected automatically from your transactions.
        </EmptyState>
      </CardContent></Card>
    );
  }
  return (
    <div className="space-y-4">
      {filter.error && <p className="text-[13px] text-warning">{filter.error}</p>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Top platform" value={top ? refs.merchants.get(top.key!)?.name ?? "Unknown" : "—"} footnote={top ? `${formatMoney(top.net, currency, { decimals: false })} · ${pct(top.share)} of spend` : undefined} />
        <StatTile label="Platforms used" value={String(summary.platformsUsed)} footnote={filter.label} />
        <StatTile label="Top 3 share" value={pct(summary.top3Share)} footnote="Of net spend in the period" />
        <StatTile label="Net spend" value={formatMoney(summary.total.net, currency, { decimals: false })} footnote={`${summary.total.expenseCount} expenses`} />
      </div>
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-[13px]">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-5 py-3 font-medium">Platform</th>
                <th className="w-[28%] px-2 py-3 font-medium">Net spend</th>
                <th className="px-2 py-3 text-right font-medium">Orders</th>
                <th className="px-2 py-3 text-right font-medium">Avg order</th>
                <th className="px-2 py-3 text-right font-medium">vs previous</th>
                <th className="px-5 py-3 text-right font-medium">6-month trend</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => {
                const name = r.key ? refs.merchants.get(r.key)?.name ?? "Unknown merchant" : "No merchant";
                return (
                  <tr key={r.key ?? "none"} className="transition-colors hover:bg-accent/40">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-muted/50 text-xs font-semibold text-muted-foreground">{name.charAt(0).toUpperCase()}</span>
                        {r.key ? <Link href={`/platforms/${r.key}`} className="font-medium hover:underline">{name}</Link> : <span className="text-muted-foreground">{name}</span>}
                      </div>
                    </td>
                    <td className="px-2 py-3">
                      <div className="flex items-center gap-3">
                        <span className="w-20 shrink-0 font-medium tabular">{formatMoney(r.net, currency, { decimals: false })}</span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-chart-1" style={{ width: `${Math.max(0, (r.net / max) * 100)}%` }} /></div>
                        <span className="w-10 shrink-0 text-right text-xs text-muted-foreground tabular">{pct(r.share)}</span>
                      </div>
                      {r.refunds > 0 && <p className="mt-0.5 text-xs text-muted-foreground">−{formatMoney(r.refunds, currency, { decimals: false })} refunds</p>}
                    </td>
                    <td className="px-2 py-3 text-right tabular">{r.expenseCount}<span className="block text-xs text-subtle-foreground">{r.ordersPerWeek}/wk</span></td>
                    <td className="px-2 py-3 text-right tabular">{r.expenseCount ? formatMoney(r.averageOrder, currency, { decimals: false }) : "—"}</td>
                    <td className="px-2 py-3 text-right"><ChangeBadge percent={r.percent} difference={r.difference} /></td>
                    <td className="px-5 py-3 text-right"><Sparkline values={r.trend} label={`${name} monthly net spend ${trendLabel}: ${r.trend.map((v) => formatMoney(v, currency, { decimals: false })).join(", ")}`} className="ml-auto" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="text-xs text-subtle-foreground">
        “vs previous” compares with the same elapsed days of the previous {filter.period === "this_week" ? "week" : filter.period === "this_month" ? "month" : "period"}. Platforms are merchants; categories and payment methods are tracked separately.
      </p>
    </div>
  );
}

function PlatformsSkeleton() {
  return <div className="space-y-4"><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div><Skeleton className="h-96 rounded-xl" /></div>;
}

export default function PlatformsPage({ searchParams }: PageProps<"/platforms">) {
  return (
    <>
      <PageHeader title="Platforms" description="Which apps and merchants take the most of your money."
        actions={<Suspense fallback={<div className="h-8 w-[420px] max-w-full animate-pulse rounded-lg bg-muted" />}><PeriodFilter /></Suspense>} />
      <Suspense fallback={<PlatformsSkeleton />}><Content searchParams={searchParams} /></Suspense>
    </>
  );
}
