import { CircleAlertIcon, CircleCheckIcon, TargetIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { OverviewData } from "@/lib/analytics/overview";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";

const LEVEL = {
  ok: { label: "On track", icon: CircleCheckIcon, text: "text-success", fill: "bg-chart-1" },
  "70": { label: "70% used", icon: CircleAlertIcon, text: "text-warning", fill: "bg-warning" },
  "85": { label: "85% used", icon: TriangleAlertIcon, text: "text-warning", fill: "bg-warning" },
  "100": { label: "Over budget", icon: TriangleAlertIcon, text: "text-danger", fill: "bg-danger" },
} as const;

export function BudgetCard({ data, currency }: { data: OverviewData; currency: CurrencyCode }) {
  const b = data.budget;
  return (
    <Card className="flex flex-col">
      <CardHeader>
        <div>
          <CardTitle>Monthly budget</CardTitle>
          <CardDescription>This month · net spend</CardDescription>
        </div>
      </CardHeader>
      {!b ? (
        <EmptyState
          icon={TargetIcon}
          title="No budget set"
          action={<Button asChild variant="secondary" size="sm"><Link href="/budgets">Set a budget</Link></Button>}
          className="flex-1 py-6"
        >
          Set a monthly limit to see utilisation and get alerts at 70%, 85% and 100%.
        </EmptyState>
      ) : (
        <CardContent className="flex flex-1 flex-col justify-between gap-5">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[26px] font-semibold leading-none tracking-tight">{Math.round(b.utilisation * 100)}%</span>
              <span className={cn("flex items-center gap-1 text-xs font-medium", LEVEL[b.level].text)}>
                {(() => { const I = LEVEL[b.level].icon; return <I className="size-3.5" />; })()}
                {LEVEL[b.level].label}
              </span>
            </div>
            <div className="relative mt-4">
              <div className="h-2 overflow-hidden rounded-full bg-chart-1-soft/50">
                <div className={cn("h-full rounded-full transition-[width] duration-700 ease-out", LEVEL[b.level].fill)} style={{ width: `${Math.min(100, b.utilisation * 100)}%` }} />
              </div>
              {[70, 85].map((m) => (
                <span key={m} aria-hidden className="absolute -top-1 h-4 w-px bg-border" style={{ left: `${m}%` }} />
              ))}
            </div>
            <div className="mt-2 flex justify-between text-xs text-muted-foreground tabular">
              <span>{formatMoney(b.spent, currency, { decimals: false })} spent</span>
              <span>of {formatMoney(b.amount, currency, { decimals: false })}</span>
            </div>
          </div>
          {b.spent < b.amount && (
            <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-3">
              <p className="text-xs text-muted-foreground">Daily allowance · next {b.daysRemaining} day{b.daysRemaining === 1 ? "" : "s"}</p>
              <p className="mt-1 text-lg font-semibold tracking-tight">{formatMoney(b.dailyAllowance, currency, { decimals: false })}<span className="text-sm font-normal text-muted-foreground"> / day</span></p>
            </div>
          )}
          <p className="text-[13px] text-muted-foreground">
            {b.spent <= b.amount
              ? <><span className="font-medium text-foreground">{formatMoney(b.amount - b.spent, currency, { decimals: false })}</span> left this month</>
              : <><span className="font-medium text-danger">{formatMoney(b.spent - b.amount, currency, { decimals: false })}</span> over budget</>}
            {data.projection?.reliable && data.projection.monthEnd > b.amount && b.spent <= b.amount && (
              <> · at your recent daily average you may exceed it by month end (estimate)</>
            )}
          </p>
        </CardContent>
      )}
    </Card>
  );
}
