/**
 * Weekly and monthly series for the Analytics page.
 *
 * Periods differ in length (28–31-day months, the partial current week/month), so every period carries a
 * DAILY AVERAGE over the days that have elapsed in it; period-on-period change is computed on that
 * average. The current period is flagged partial and must be shown as provisional.
 */
import { averageMinor, type Paise } from "@/lib/money";
import {
  lastCompleteWeeks, localDayCount, monthRange, percentChange, toLocalISODate, weekRange,
  type PeriodContext, type Range,
} from "@/lib/time/periods";
import { breakdown, isCounted, inRange, totals, type SpendTxn, type Totals } from "./summary";

export interface PeriodPoint extends Totals {
  start: string; // local YYYY-MM-DD of the period start
  end: string;   // local YYYY-MM-DD of the last day (full period)
  range: Range;  // what was measured (truncated at now when partial)
  days: number;  // local days in the full period
  elapsedDays: number;
  isPartial: boolean;
  dailyAverage: Paise;
  /** % change in daily average vs the previous period; null when previous average ≤ 0 or no previous. */
  changePercent: number | null;
}

function point(txns: readonly SpendTxn[], full: Range, now: Date, timezone: string): Omit<PeriodPoint, "changePercent"> {
  const isPartial = now.getTime() < full.end.getTime();
  const range = isPartial ? { start: full.start, end: new Date(Math.max(now.getTime(), full.start.getTime())) } : full;
  const t = totals(txns, range);
  const elapsedDays = localDayCount(range, timezone);
  return {
    ...t,
    start: toLocalISODate(full.start, timezone),
    end: toLocalISODate(new Date(full.end.getTime() - 1), timezone),
    range, days: localDayCount(full, timezone), elapsedDays, isPartial,
    dailyAverage: averageMinor(t.net, elapsedDays),
  };
}

function withChange(points: Omit<PeriodPoint, "changePercent">[]): PeriodPoint[] {
  return points.map((p, i) => {
    const prev = points[i - 1];
    return { ...p, changePercent: prev && prev.dailyAverage > 0 ? percentChange(prev.dailyAverage, p.dailyAverage) : null };
  });
}

/** Last `n` weeks including the current (oldest first). */
export function weeklySeries(txns: readonly SpendTxn[], c: PeriodContext, n: number): PeriodPoint[] {
  const now = c.now ?? new Date();
  const ranges = Array.from({ length: n }, (_, i) => weekRange(c, -(n - 1 - i)));
  return withChange(ranges.map((r) => point(txns, r, now, c.timezone)));
}

/** Last `n` months including the current (oldest first). */
export function monthlySeries(txns: readonly SpendTxn[], c: PeriodContext, n: number): PeriodPoint[] {
  const now = c.now ?? new Date();
  const ranges = Array.from({ length: n }, (_, i) => monthRange(c, -(n - 1 - i)));
  return withChange(ranges.map((r) => point(txns, r, now, c.timezone)));
}

export interface WeekdayPoint {
  weekday: number; // 0 = Sunday … 6 = Saturday
  label: string;
  average: Paise;  // average net spend on this weekday across the sampled weeks
  total: Paise;
}

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Average net spend per weekday over the last `weeks` COMPLETE weeks, ordered from the week start. */
export function weekdayPattern(txns: readonly SpendTxn[], c: PeriodContext, weeks: number): { points: WeekdayPoint[]; weeks: number; range: Range } {
  const ranges = lastCompleteWeeks(c, weeks);
  const range = { start: ranges[0]!.start, end: ranges.at(-1)!.end };
  const sums = new Array<number>(7).fill(0);
  const dayOf = new Intl.DateTimeFormat("en-US", { timeZone: c.timezone, weekday: "short" });
  for (const t of txns) {
    if (!isCounted(t) || !inRange(t, range)) continue;
    const wd = WEEKDAY.indexOf(dayOf.format(t.occurredAt));
    sums[wd]! += t.kind === "expense" ? t.amountPaise : -t.amountPaise;
  }
  const start = c.weekStartsOn ?? 1;
  const points = Array.from({ length: 7 }, (_, i) => {
    const wd = (start + i) % 7;
    return { weekday: wd, label: WEEKDAY[wd]!, total: sums[wd]!, average: averageMinor(sums[wd]!, weeks) };
  });
  return { points, weeks, range };
}

export interface CategoryMonthRow {
  key: string | null;
  values: Paise[]; // net per month, aligned with the months passed in
  total: Paise;
}

/** Net spend per category for each month (rows sorted by total, top `limit` + "everything else"). */
export function categoryByMonth(txns: readonly SpendTxn[], months: Range[], limit = 8): { rows: CategoryMonthRow[]; other: CategoryMonthRow | null } {
  const all = new Map<string | null, Paise[]>();
  months.forEach((m, i) => {
    for (const r of breakdown(txns, m, (t) => t.categoryId)) {
      let v = all.get(r.key);
      if (!v) all.set(r.key, (v = new Array<number>(months.length).fill(0)));
      v[i] = r.net;
    }
  });
  const rows = [...all.entries()].map(([key, values]) => ({ key, values, total: values.reduce((a, b) => a + b, 0) }))
    .sort((a, b) => b.total - a.total);
  const top = rows.slice(0, limit);
  const rest = rows.slice(limit);
  const other = rest.length
    ? { key: "__other__", values: months.map((_, i) => rest.reduce((s, r) => s + r.values[i]!, 0)), total: rest.reduce((s, r) => s + r.total, 0) }
    : null;
  return { rows: top, other };
}


/**
 * Drops periods before the first one with any transaction (they are "no data yet", not ₹0 spend).
 * Always keeps at least `keep` trailing periods so current-vs-previous still renders.
 */
export function trimLeadingEmpty<T extends Totals>(points: readonly T[], keep = 2): T[] {
  const first = points.findIndex((p) => p.expenseCount + p.refundCount > 0);
  const cut = first === -1 ? points.length : first;
  return points.slice(Math.min(cut, Math.max(0, points.length - keep)));
}
