import { Info } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ChangeBadge } from "@/components/analytics/change-badge";
import { CompareControls } from "@/components/analytics/compare-controls";
import { CumulativeChart } from "@/components/analytics/cumulative-chart";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { ComparisonResult, Mover } from "@/lib/analytics/compare";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import type { Range } from "@/lib/time/periods";
import { cn } from "@/lib/utils";
import { getComparison } from "@/server/analytics";
import type { RefMaps } from "@/server/spend-data";

export const metadata: Metadata = { title: "Spending comparison" };

function rangeLabel(r: Range, tz: string) {
  const f = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: tz });
  const last = new Date(r.end.getTime() - 1);
  return f.formatRange ? f.formatRange(r.start, last) : `${f.format(r.start)} – ${f.format(last)}`;
}

const TITLES = {
  week: ["This week so far", "Same days last week"],
  month: ["This month so far", "Same days last month"],
  last_week: ["Last week", "The week before"],
  last_month: ["Last month", "The month before"],
  custom: ["Range A", "Range B"],
} as const;

function MoverTable({ title, rows, name, currency, basis }: { title: string; rows: Mover[]; name: (k: string | null) => string; currency: CurrencyCode; basis: ComparisonResult["spec"]["basis"] }) {
  const unit = basis === "daily_average" ? " / day" : "";
  return (
    <Card className="overflow-hidden">
      <CardHeader><div><CardTitle>{title}</CardTitle><CardDescription>Biggest changes first{basis === "daily_average" ? ", per day" : ""}.</CardDescription></div></CardHeader>
      {rows.length === 0 ? <CardContent><p className="text-[13px] text-muted-foreground">No spending in either period.</p></CardContent> : (
        <div className="overflow-x-auto pt-3">
          <table className="w-full min-w-[460px] text-[13px]">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="px-5 py-2 font-medium">Name</th>
                <th className="px-2 py-2 text-right font-medium">Before</th>
                <th className="px-2 py-2 text-right font-medium">Now</th>
                <th className="px-5 py-2 text-right font-medium">Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.slice(0, 8).map((m) => (
                <tr key={m.key ?? "none"}>
                  <td className="max-w-[180px] truncate px-5 py-2.5">{name(m.key)}</td>
                  <td className="px-2 py-2.5 text-right tabular text-muted-foreground">{formatMoney(m.previous, currency, { decimals: false })}{unit}</td>
                  <td className="px-2 py-2.5 text-right tabular">{formatMoney(m.current, currency, { decimals: false })}{unit}</td>
                  <td className="px-5 py-2.5 text-right">
                    <span className={cn("mr-2 text-xs tabular", m.difference > 0 ? "text-danger" : m.difference < 0 ? "text-success" : "text-muted-foreground")}>
                      {formatMoney(m.difference, currency, { decimals: false, signed: true })}
                    </span>
                    <ChangeBadge percent={m.percent} difference={m.difference} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Stat({ label, now, before, currency, invert }: { label: string; now: number; before: number; currency: CurrencyCode; invert?: boolean }) {
  const diff = now - before;
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-base font-semibold tabular">{formatMoney(now, currency, { decimals: false })}</p>
      <p className="text-xs text-muted-foreground tabular">
        {formatMoney(before, currency, { decimals: false })} before
        {diff !== 0 && <span className={cn("ml-1", (invert ? diff < 0 : diff > 0) ? "text-danger" : "text-success")}>({formatMoney(diff, currency, { decimals: false, signed: true })})</span>}
      </p>
    </div>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/compare">["searchParams"] }) {
  const { profile, refs, result: r, error } = await getComparison(await searchParams);
  const currency = profile.currency, tz = profile.timezone;
  const s = r.spec;
  const [curTitle, prevTitle] = TITLES[s.mode];
  const name = (map: RefMaps["categories"] | RefMaps["merchants"], none: string) => (k: string | null) => (k ? map.get(k)?.name ?? "Unknown" : none);
  const basisLabel = s.basis === "daily_average" ? "Spend per day" : "Net spend";

  return (
    <div className="space-y-4">
      {error && <p role="alert" className="text-[13px] text-warning">{error} Showing this month instead.</p>}
      <Card>
        <CardContent className="pt-5">
          <div className="grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[13px] text-muted-foreground">{basisLabel}: {curTitle.toLowerCase()} vs {prevTitle.toLowerCase()}</p>
                {s.isPartial && <Badge variant="warning">Provisional</Badge>}
              </div>
              <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-2">
                <span className="text-[34px] font-semibold leading-none tracking-tight tabular">{formatMoney(r.currentValue, currency, { decimals: false })}</span>
                <span className="text-muted-foreground tabular">vs {formatMoney(r.previousValue, currency, { decimals: false })}</span>
                {r.previousHasData ? <ChangeBadge percent={r.percent} difference={r.difference} /> : <Badge variant="neutral">No spending before</Badge>}
              </div>
              <p className="mt-2 text-[13px] text-muted-foreground">
                {r.difference === 0 ? "No change." : <>{formatMoney(Math.abs(r.difference), currency, { decimals: false })} {r.difference > 0 ? "more" : "less"}{s.basis === "daily_average" ? " per day" : ""}.</>}
                {" "}{curTitle}: {rangeLabel(s.current, tz)}. {prevTitle}: {rangeLabel(s.previous, tz)}.
              </p>
            </div>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-4 border-t border-border pt-4 sm:grid-cols-4">
            <Stat label="Net spend" now={r.current.net} before={r.previous.net} currency={currency} />
            <Stat label="Spent" now={r.current.gross} before={r.previous.gross} currency={currency} />
            <Stat label="Refunds" now={r.current.refunds} before={r.previous.refunds} currency={currency} invert />
            <Stat label="Per day" now={r.currentDailyAverage} before={r.previousDailyAverage} currency={currency} />
          </div>
          {(s.isPartial || s.basis === "daily_average" || s.clamped) && (
            <ul className="mt-4 space-y-1 rounded-lg bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">
              {s.isPartial && <li className="flex gap-2"><Info className="mt-px size-3.5 shrink-0" />The current period isn’t over ({s.currentDays} days so far), so it’s compared with the same number of days before. Results will change.</li>}
              {s.basis === "daily_average" && <li className="flex gap-2"><Info className="mt-px size-3.5 shrink-0" />The periods have different lengths ({s.currentDays} vs {s.previousDays} days), so spend per day is compared. Totals are shown for reference.</li>}
              {s.clamped && <li className="flex gap-2"><Info className="mt-px size-3.5 shrink-0" />Last month was shorter, so all of it is used.</li>}
            </ul>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><div><CardTitle>Running total</CardTitle><CardDescription>Net spend accumulated day by day{s.isPartial ? `; the ${prevTitle.toLowerCase().replace("same days ", "")} is shown in full for context` : ""}.</CardDescription></div></CardHeader>
        <CardContent><CumulativeChart data={r.cumulative} currency={currency} currentLabel={curTitle.replace(" so far", "")} previousLabel={s.isPartial ? prevTitle.replace("Same days ", "").replace(/^l/, "L") : prevTitle} /></CardContent>
      </Card>
      <div className="grid gap-4 xl:grid-cols-2">
        <MoverTable title="Categories" rows={r.categories} name={name(refs.categories, "Uncategorised")} currency={currency} basis={s.basis} />
        <MoverTable title="Platforms" rows={r.merchants} name={name(refs.merchants, "No merchant")} currency={currency} basis={s.basis} />
      </div>
    </div>
  );
}

export default function ComparePage({ searchParams }: PageProps<"/compare">) {
  return (
    <>
      <PageHeader title="Spending comparison" description="Fair comparisons: equal elapsed days, refunds kept separate."
        actions={<Suspense fallback={<div className="h-8 w-[420px] max-w-full animate-pulse rounded-lg bg-muted" />}><CompareControls /></Suspense>} />
      <Suspense fallback={<div className="space-y-4"><Skeleton className="h-56 rounded-xl" /><Skeleton className="h-80 rounded-xl" /></div>}>
        <Content searchParams={searchParams} />
      </Suspense>
    </>
  );
}
