import { fmtDay } from "@/components/analytics/helpers";
import type { HeatCell } from "@/lib/analytics/heatmap";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";

const LEVEL = ["bg-muted", "bg-primary/25", "bg-primary/45", "bg-primary/70", "bg-primary"];
const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function HeatmapGrid({ weeks, weekStartsOn, currency, thresholds }: { weeks: HeatCell[][]; weekStartsOn: number; currency: CurrencyCode; thresholds: number[] }) {
  const m = (v: number) => formatMoney(v, currency, { decimals: false });
  const labels = Array.from({ length: 7 }, (_, i) => NAMES[(weekStartsOn + i) % 7]);
  return (
    <div className="overflow-x-auto">
      <div className="inline-flex gap-1" role="grid" aria-label="Daily spending, last 26 weeks">
        <div className="mr-1 grid grid-rows-7 gap-1 text-[10px] text-muted-foreground">{labels.map((l, i) => <span key={l} className={cn("h-3.5 leading-3.5", i % 2 && "invisible")}>{l}</span>)}</div>
        {weeks.map((w) => (
          <div key={w[0]!.date} className="grid grid-rows-7 gap-1" role="row">
            {w.map((c) => (
              <span key={c.date} role="gridcell" title={c.future ? fmtDay(c.date) : `${fmtDay(c.date)}: ${c.net > 0 ? `${m(c.net)} · ${c.count} expense${c.count === 1 ? "" : "s"}` : "no spending"}`}
                aria-label={c.future ? undefined : `${fmtDay(c.date)} ${c.net > 0 ? m(c.net) : "no spending"}`}
                className={cn("size-3.5 rounded-[3px]", c.future ? "bg-transparent" : LEVEL[c.level])} />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <span>Less</span>{LEVEL.map((l) => <span key={l} className={cn("size-3 rounded-[3px]", l)} />)}<span>More</span>
        {thresholds[2]! > 0 && <span className="ml-3">Darkest = above {m(thresholds[2]!)} a day</span>}
      </div>
    </div>
  );
}
