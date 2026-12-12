import { BellRing, ChevronLeft, ChevronRight, Target } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { fmtMonth } from "@/components/analytics/helpers";
import { BudgetDialogButton, type BudgetDraft } from "@/components/budgets/budget-dialog";
import { BudgetHistoryChart } from "@/components/budgets/budget-history-chart";
import { BudgetMeter, LevelLabel } from "@/components/budgets/budget-meter";
import { StopBudgetButton } from "@/components/budgets/stop-budget-button";
import { CategoryIcon } from "@/components/category-icon";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_THRESHOLDS } from "@/lib/budgets/budgets";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";
import { getBudgetsPage, type BudgetLine } from "@/server/budgets";

export const metadata: Metadata = { title: "Budgets" };

type Data = Awaited<ReturnType<typeof getBudgetsPage>>;
const ym = (iso: string) => iso.slice(0, 7);
function shiftMonth(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}

function draftOf(l: BudgetLine): BudgetDraft {
  return { categoryId: l.categoryId, amountPaise: l.budget.amountPaise, isRecurring: l.budget.isRecurring, thresholds: l.budget.thresholds, locked: true, name: l.name };
}

function LineMeta({ l, currency, d }: { l: BudgetLine; currency: CurrencyCode; d: Data }) {
  const s = l.status;
  const m = (v: number) => formatMoney(v, currency, { decimals: false });
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground tabular">
      <span><span className="font-medium text-foreground">{m(s.spent)}</span> of {m(s.amount)}</span>
      <span>
        {s.over > 0 ? <span className="font-medium text-danger">{m(s.over)} over</span> : <>{m(s.remaining)} left</>}
        {s.dailyAllowance !== null && s.over === 0 && <> · {m(s.dailyAllowance)}/day for {s.daysRemaining} days</>}
        {l.budget.inherited && <> · carried from {fmtMonth(l.budget.month)}</>}
        {!l.budget.isRecurring && <> · {fmtMonth(d.month)} only</>}
      </span>
    </div>
  );
}

function OverallCard({ d }: { d: Data }) {
  const currency = d.profile.currency;
  const monthLabel = fmtMonth(d.month, true);
  const l = d.overall;
  if (!l) {
    return (
      <Card>
        <EmptyState icon={Target} title={`No monthly budget for ${monthLabel}`}
          action={<BudgetDialogButton month={ym(d.month)} monthLabel={monthLabel} categories={d.categories} suggestion={d.overallSuggestion}
            draft={{ categoryId: null, amountPaise: null, isRecurring: true, thresholds: [...DEFAULT_THRESHOLDS], locked: true, name: "monthly budget" }} variant="default">Set monthly budget</BudgetDialogButton>}>
          A single limit for all spending. You’ll get alerts at 70%, 85% and 100%.
          {d.overallSuggestion ? ` Your recent average is ${formatMoney(d.overallSuggestion, currency, { decimals: false })} a month.` : ""}
        </EmptyState>
      </Card>
    );
  }
  const s = l.status;
  return (
    <Card>
      <CardHeader>
        <div><CardTitle>Monthly budget</CardTitle><CardDescription>All spending · net of refunds</CardDescription></div>
        <div className="flex items-center gap-1">
          <BudgetDialogButton month={ym(d.month)} monthLabel={monthLabel} categories={d.categories} draft={draftOf(l)} suggestion={d.overallSuggestion} variant="ghost" size="icon-sm" iconOnly />
          <StopBudgetButton month={ym(d.month)} monthLabel={monthLabel} categoryId={null} name="monthly budget" />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[30px] font-semibold leading-none tracking-tight">{Math.round(s.utilisation * 100)}%</span>
          <LevelLabel level={s.level} />
        </div>
        <BudgetMeter utilisation={s.utilisation} level={s.level} thresholds={l.budget.thresholds} pace={s.expectedByNow !== null ? s.expectedByNow / s.amount : null} label="Monthly budget" />
        <LineMeta l={l} currency={currency} d={d} />
        {s.expectedByNow !== null && (
          <p className="text-[13px] text-muted-foreground">
            {s.spent > s.expectedByNow
              ? <>You’re <span className="font-medium text-foreground">{formatMoney(s.spent - s.expectedByNow, currency, { decimals: false })}</span> ahead of an even pace (▼ marker) for day {d.elapsed} of {d.days}.</>
              : <>You’re <span className="font-medium text-foreground">{formatMoney(s.expectedByNow - s.spent, currency, { decimals: false })}</span> under an even pace (▼ marker) for day {d.elapsed} of {d.days}.</>}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function CategoryBudgets({ d }: { d: Data }) {
  const currency = d.profile.currency;
  const monthLabel = fmtMonth(d.month, true);
  return (
    <Card>
      <CardHeader>
        <div><CardTitle>Category budgets</CardTitle><CardDescription>Sorted by how much is used</CardDescription></div>
        <BudgetDialogButton month={ym(d.month)} monthLabel={monthLabel} categories={d.categories.filter((c) => !d.categoryLines.some((l) => l.categoryId === c.id))}
          draft={{ categoryId: d.categories.find((c) => !d.categoryLines.some((l) => l.categoryId === c.id))?.id ?? null, amountPaise: null, isRecurring: true, thresholds: [...DEFAULT_THRESHOLDS], locked: false }} />
      </CardHeader>
      {d.categoryLines.length === 0 ? (
        <EmptyState icon={Target} title="No category budgets">Limit specific categories such as food delivery or shopping.</EmptyState>
      ) : (
        <ul className="divide-y divide-border">
          {d.categoryLines.map((l) => (
            <li key={l.key} className="flex gap-3 px-5 py-3.5">
              <CategoryIcon icon={l.icon} />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Link href={`/transactions?category=${l.categoryId}&from=${d.month}`} className="truncate text-[13.5px] font-medium hover:underline">{l.name}</Link>
                  <div className="flex items-center gap-2">
                    <span className="text-xs tabular text-muted-foreground">{Math.round(l.status.utilisation * 100)}%</span>
                    <LevelLabel level={l.status.level} className="hidden sm:inline-flex" />
                  </div>
                </div>
                <BudgetMeter utilisation={l.status.utilisation} level={l.status.level} thresholds={l.budget.thresholds} pace={l.status.expectedByNow !== null ? l.status.expectedByNow / l.status.amount : null} label={l.name} />
                <LineMeta l={l} currency={currency} d={d} />
              </div>
              <div className="flex shrink-0 items-start gap-0.5">
                <BudgetDialogButton month={ym(d.month)} monthLabel={monthLabel} categories={d.categories} draft={draftOf(l)} variant="ghost" size="icon-sm" iconOnly />
                <StopBudgetButton month={ym(d.month)} monthLabel={monthLabel} categoryId={l.categoryId} name={`${l.name} budget`} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Unbudgeted({ d }: { d: Data }) {
  if (!d.unbudgeted.length) return null;
  const currency = d.profile.currency;
  const monthLabel = fmtMonth(d.month, true);
  return (
    <Card>
      <CardHeader><div><CardTitle>Without a budget</CardTitle><CardDescription>Spending in {monthLabel} in categories with no limit</CardDescription></div></CardHeader>
      <ul className="divide-y divide-border">
        {d.unbudgeted.slice(0, 8).map((u) => (
          <li key={u.categoryId} className="flex items-center gap-3 px-5 py-2.5">
            <CategoryIcon icon={u.icon} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-medium">{u.name}</p>
              <p className="text-xs text-muted-foreground tabular">
                {formatMoney(u.net, currency, { decimals: false })} this month{u.suggestion ? ` · 3-month average ${formatMoney(u.suggestion, currency, { decimals: false })}` : ""}
              </p>
            </div>
            <BudgetDialogButton month={ym(d.month)} monthLabel={monthLabel} categories={d.categories} suggestion={u.suggestion}
              draft={{ categoryId: u.categoryId, amountPaise: null, isRecurring: true, thresholds: [...DEFAULT_THRESHOLDS], locked: true, name: u.name }} variant="ghost">Set budget</BudgetDialogButton>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function History({ d }: { d: Data }) {
  const currency = d.profile.currency;
  const rows = d.history.filter((h) => !h.isFuture);
  return (
    <Card className="overflow-hidden">
      <CardHeader><div><CardTitle>Budget vs actual</CardTitle><CardDescription>Net spend against the monthly budget (dashed), last 6 months</CardDescription></div></CardHeader>
      <CardContent><BudgetHistoryChart data={d.history} currency={currency} /></CardContent>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-[13px]">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-y border-border">
              <th className="px-5 py-2 font-medium">Month</th>
              <th className="px-2 py-2 text-right font-medium">Budget</th>
              <th className="px-2 py-2 text-right font-medium">Net spend</th>
              <th className="px-2 py-2 text-right font-medium">Used</th>
              <th className="px-5 py-2 text-right font-medium">Category budgets kept</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {[...rows].reverse().map((h) => {
              const used = h.budget ? h.net / h.budget : null;
              return (
                <tr key={h.month}>
                  <td className="px-5 py-2.5">
                    <Link href={`/budgets?month=${ym(h.month)}`} className="hover:underline">{fmtMonth(h.month, true)}</Link>
                    {h.isPartial && <Badge variant="neutral" className="ml-2">So far</Badge>}
                  </td>
                  <td className="px-2 py-2.5 text-right tabular">{h.budget ? formatMoney(h.budget, currency, { decimals: false }) : <span className="text-subtle-foreground">—</span>}</td>
                  <td className="px-2 py-2.5 text-right tabular">{formatMoney(h.net, currency, { decimals: false })}</td>
                  <td className="px-2 py-2.5 text-right tabular">
                    {used === null ? <span className="text-subtle-foreground">—</span>
                      : <span className={cn(used > 1 ? "text-danger" : used >= 0.85 ? "text-warning" : "")}>{Math.round(used * 100)}%{used > 1 && !h.isPartial ? " · over" : ""}</span>}
                  </td>
                  <td className="px-5 py-2.5 text-right tabular text-muted-foreground">
                    {h.categoryBudgets ? `${h.categoriesWithin} of ${h.categoryBudgets}${h.isPartial ? " so far" : ""}` : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function MonthAlerts({ d }: { d: Data }) {
  if (!d.alerts.length) return null;
  return (
    <Card>
      <CardHeader><div><CardTitle>Alerts this month</CardTitle><CardDescription>Raised once per threshold</CardDescription></div></CardHeader>
      <ul className="divide-y divide-border">
        {d.alerts.map((a) => (
          <li key={a.id} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
            <BellRing className={cn("size-4 shrink-0", a.severity === "critical" ? "text-danger" : a.severity === "warning" ? "text-warning" : "text-muted-foreground")} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{a.title}</span>
            <time className="shrink-0 text-xs text-muted-foreground" dateTime={a.created_at}>
              {new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: d.profile.timezone }).format(new Date(a.created_at))}
            </time>
          </li>
        ))}
      </ul>
    </Card>
  );
}

async function Budgets({ searchParams }: { searchParams: PageProps<"/budgets">["searchParams"] }) {
  const d = await getBudgetsPage(await searchParams);
  const prev = shiftMonth(d.month, -1), next = shiftMonth(d.month, 1);
  const isCurrent = d.month === d.currentMonth;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="Month" className="inline-flex items-center rounded-lg border border-border bg-card p-0.5">
          {prev >= d.earliest ? (
            <Button asChild variant="ghost" size="icon-sm"><Link href={`/budgets?month=${ym(prev)}`} aria-label="Previous month" scroll={false}><ChevronLeft /></Link></Button>
          ) : <Button variant="ghost" size="icon-sm" disabled aria-label="Previous month"><ChevronLeft /></Button>}
          <span className="min-w-36 px-2 text-center text-[13px] font-medium">{fmtMonth(d.month, true)}</span>
          {next <= d.nextMonth ? (
            <Button asChild variant="ghost" size="icon-sm"><Link href={`/budgets?month=${ym(next)}`} aria-label="Next month" scroll={false}><ChevronRight /></Link></Button>
          ) : <Button variant="ghost" size="icon-sm" disabled aria-label="Next month"><ChevronRight /></Button>}
        </nav>
        {isCurrent ? <Badge variant="neutral">Day {d.elapsed} of {d.days}</Badge>
          : d.month > d.currentMonth ? <Badge variant="default">Planning</Badge>
          : <Button asChild variant="ghost" size="sm"><Link href="/budgets">Back to this month</Link></Button>}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-4"><OverallCard d={d} /><MonthAlerts d={d} /><Unbudgeted d={d} /></div>
        <div className="space-y-4"><CategoryBudgets d={d} /><History d={d} /></div>
      </div>
    </div>
  );
}

function BudgetsSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <Skeleton className="h-9 w-56 rounded-lg" />
      <div className="grid gap-4 xl:grid-cols-[5fr_7fr]"><Skeleton className="h-64 rounded-xl" /><Skeleton className="h-96 rounded-xl" /></div>
    </div>
  );
}

export default function BudgetsPage({ searchParams }: PageProps<"/budgets">) {
  return (
    <>
      <PageHeader title="Budgets" description="Monthly limits overall and by category, tracked on net spend." />
      <Suspense fallback={<BudgetsSkeleton />}><Budgets searchParams={searchParams} /></Suspense>
    </>
  );
}
