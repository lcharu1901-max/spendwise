import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ChangeBadge } from "@/components/analytics/change-badge";
import { categoryRows } from "@/components/analytics/helpers";
import { PeriodBars } from "@/components/analytics/period-bars";
import { PageHeader } from "@/components/layout/page-header";
import { RankedList } from "@/components/overview/ranked-list";
import { StatTile } from "@/components/overview/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { averageMinor, formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { getPlatformDetail } from "@/server/analytics";

export const metadata: Metadata = { title: "Platform" };

async function Detail({ params }: { params: PageProps<"/platforms/[id]">["params"] }) {
  const { id } = await params;
  const d = await getPlatformDetail(id);
  if (!d) notFound();
  const currency = d.profile.currency;
  const { month } = d;
  const fmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: d.profile.timezone });
  return (
    <>
      <PageHeader title={d.merchant.name} description="Platform details"
        actions={<>
          <Button asChild variant="ghost"><Link href="/platforms"><ArrowLeft /> Platforms</Link></Button>
          <Button asChild variant="secondary"><Link href={`/transactions?merchant=${d.merchant.id}`}>All transactions</Link></Button>
        </>} />
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="This month" value={formatMoney(month.current.net, currency, { decimals: false })} badge={<Badge variant="neutral">So far</Badge>}
            delta={<ChangeBadge percent={month.percent} difference={month.difference} noBaseline="None last month" />} footnote={`vs ${formatMoney(month.previous.net, currency, { decimals: false })} same days last month`} />
          <StatTile label="Share of this month" value={d.shareOfMonth === null ? "—" : `${Math.round(d.shareOfMonth * 100)}%`} footnote="Of your net spend" />
          <StatTile label="Last 12 months" value={formatMoney(d.year.net, currency, { decimals: false })} footnote={`${d.year.expenseCount} orders${d.year.refunds ? ` · −${formatMoney(d.year.refunds, currency, { decimals: false })} refunds` : ""}`} />
          <StatTile label="Average order" value={d.year.expenseCount ? formatMoney(averageMinor(d.year.gross, d.year.expenseCount), currency, { decimals: false }) : "—"} footnote="Last 12 months" />
        </div>
        <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
          <Card>
            <CardHeader><div><CardTitle>Monthly net spend</CardTitle><CardDescription>Last 12 months at {d.merchant.name}.</CardDescription></div></CardHeader>
            <CardContent><PeriodBars data={d.series} currency={currency} granularity="month" /></CardContent>
          </Card>
          <Card>
            <CardHeader><div><CardTitle>Categories</CardTitle><CardDescription>What was bought here, last 12 months.</CardDescription></div></CardHeader>
            <CardContent><RankedList rows={categoryRows(d.categories, d.refs)} currency={currency} variant="category" /></CardContent>
          </Card>
        </div>
        <Card>
          <CardHeader><CardTitle>Recent transactions</CardTitle></CardHeader>
          <CardContent>
            <ul className="divide-y divide-border">
              {d.recent.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0"><p className="truncate text-[13.5px]">{t.description}</p><p className="text-xs text-muted-foreground">{fmt.format(t.occurredAt)}</p></div>
                  <span className={cn("shrink-0 text-[13.5px] tabular", t.kind !== "expense" && "text-success", (t.status !== "completed" || t.isExcluded) && "text-muted-foreground line-through")}>
                    {t.kind !== "expense" ? "+" : ""}{formatMoney(t.amountPaise, currency)}
                  </span>
                </li>
              ))}
              {d.recent.length === 0 && <li className="text-[13px] text-muted-foreground">No transactions in the last 12 months.</li>}
            </ul>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

export default function PlatformDetailPage({ params }: PageProps<"/platforms/[id]">) {
  return (
    <Suspense fallback={<div className="space-y-4"><Skeleton className="h-12 w-64" /><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}</div><Skeleton className="h-80 rounded-xl" /></div>}>
      <Detail params={params} />
    </Suspense>
  );
}
