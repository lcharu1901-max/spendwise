import { CategoryIcon } from "@/components/category-icon";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { RankedRow } from "@/lib/analytics/overview";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";

function pct(share: number | null) {
  if (share === null) return "—";
  const v = share * 100;
  return v > 0 && v < 1 ? "<1%" : `${Math.round(v)}%`;
}

/** Ranked horizontal bars: one hue for every row (magnitude, not identity). */
export function RankedList({ rows, currency, variant, limit = 6 }: {
  rows: RankedRow[]; currency: CurrencyCode; variant: "category" | "platform"; limit?: number;
}) {
  const shown = rows.slice(0, limit);
  const hidden = rows.length - shown.length;
  const max = Math.max(...shown.map((r) => r.net), 1);
  return (
    <div className="flex flex-col">
      <ul className="flex flex-col gap-1">
        {shown.map((r, i) => (
          <li key={r.id ?? `none-${i}`}>
            <Tooltip>
              <TooltipTrigger asChild>
                <div tabIndex={0} className="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-2 outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent/60">
                  {variant === "category" ? (
                    <CategoryIcon icon={r.icon} />
                  ) : (
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-muted/50 text-xs font-semibold text-muted-foreground">
                      {r.name.charAt(0).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-[13.5px] font-medium">{r.name}</span>
                      <span className="shrink-0 text-[13.5px] font-medium tabular">{formatMoney(r.net, currency, { decimals: false })}</span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-3">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn("h-full rounded-full bg-chart-1 transition-[width] duration-700 ease-out", r.net <= 0 && "bg-chart-muted")}
                          style={{ width: `${Math.max(0, (r.net / max) * 100)}%` }}
                        />
                      </div>
                      <span className="w-14 shrink-0 text-right text-xs text-muted-foreground tabular">
                        {variant === "platform" ? `${r.count} txn${r.count === 1 ? "" : "s"}` : pct(r.share)}
                      </span>
                    </div>
                  </div>
                </div>
              </TooltipTrigger>
              <TooltipContent side="left" className="w-56">
                <p className="mb-1.5 font-medium">{r.name}</p>
                <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular">
                  <span className="text-muted-foreground">Net spend</span><span className="text-right">{formatMoney(r.net, currency)}</span>
                  <span className="text-muted-foreground">Spent</span><span className="text-right">{formatMoney(r.gross, currency)}</span>
                  <span className="text-muted-foreground">Refunds</span><span className="text-right">{r.refunds ? `−${formatMoney(r.refunds, currency)}` : "—"}</span>
                  <span className="text-muted-foreground">Transactions</span><span className="text-right">{r.count}</span>
                  <span className="text-muted-foreground">Average</span><span className="text-right">{formatMoney(r.averageExpense, currency)}</span>
                  <span className="text-muted-foreground">Share of spend</span><span className="text-right">{pct(r.share)}</span>
                </div>
              </TooltipContent>
            </Tooltip>
          </li>
        ))}
      </ul>
      {hidden > 0 && <p className="mt-2 text-xs text-muted-foreground">+ {hidden} more {variant === "category" ? "categories" : "platforms"}</p>}
    </div>
  );
}
