/**
 * Spending comparison engine.
 *
 * Rules (docs/ARCHITECTURE.md §5):
 * - Week / month comparisons use EQUIVALENT ELAPSED windows (weekComparison / monthComparison): on the
 *   12th, this month means days 1–12 and is compared with days 1–12 of last month.
 * - When the two windows cover a different number of local days (complete months of 31 vs 28 days,
 *   a clamped month-to-date window, or unequal custom ranges) the headline compares DAILY AVERAGES;
 *   totals are still shown. Equal-length windows compare totals.
 * - Net spend (expenses − refunds) is the headline metric; gross and refunds are reported separately.
 * - A non-positive previous value yields no percentage (never "∞%" or "+100% from zero").
 * - A partial current period is labelled provisional.
 */
import { averageMinor, type Paise } from "@/lib/money";
import {
  customRange, localDayCount, monthComparison, percentChange, toLocalISODate, weekComparison,
  type ComparisonWindows, type PeriodContext, type Range,
} from "@/lib/time/periods";
import { breakdown, isCounted, inRange, totals, type SpendTxn, type Totals } from "./summary";

export const COMPARE_MODES = [
  { value: "week", label: "This week vs last week" },
  { value: "month", label: "This month vs last month" },
  { value: "last_week", label: "Last week vs week before" },
  { value: "last_month", label: "Last month vs month before" },
  { value: "custom", label: "Custom ranges" },
] as const;
export type CompareMode = (typeof COMPARE_MODES)[number]["value"];

export type CompareBasis = "total" | "daily_average";

export interface CompareSpec extends ComparisonWindows {
  mode: CompareMode;
  basis: CompareBasis;
  currentDays: number;
  previousDays: number;
}

export const MAX_COMPARE_DAYS = 366;

/** Build the windows for a mode. Custom ranges: `b` defaults to the equal-length period just before `a`. */
export function compareSpec(
  mode: CompareMode,
  c: PeriodContext,
  custom?: { aFrom: string; aTo: string; bFrom?: string; bTo?: string },
): CompareSpec {
  let w: ComparisonWindows;
  switch (mode) {
    case "week": w = weekComparison(c, 0); break;
    case "month": w = monthComparison(c, 0); break;
    case "last_week": w = weekComparison(c, -1); break;
    case "last_month": w = monthComparison(c, -1); break;
    case "custom": {
      if (!custom) throw new Error("Custom comparison needs ranges");
      const now = c.now ?? new Date();
      const a = customRange(c, custom.aFrom, custom.aTo);
      const aDays = localDayCount(a, c.timezone);
      if (aDays > MAX_COMPARE_DAYS) throw new Error("Ranges are limited to one year");
      if (a.start.getTime() > now.getTime()) throw new Error("The first range is in the future");
      let b: Range;
      if (custom.bFrom && custom.bTo) {
        b = customRange(c, custom.bFrom, custom.bTo);
        if (localDayCount(b, c.timezone) > MAX_COMPARE_DAYS) throw new Error("Ranges are limited to one year");
      } else {
        // Same number of local days, ending the day before `a` starts.
        const aStart = toLocalISODate(a.start, c.timezone);
        const end = shiftISODate(aStart, -1);
        b = customRange(c, shiftISODate(end, -(aDays - 1)), end);
      }
      const isPartial = a.end.getTime() > now.getTime();
      const current = isPartial ? { start: a.start, end: now } : a;
      w = { current, previous: b, isPartial, clamped: false, currentFull: a, previousFull: b };
      break;
    }
  }
  const currentDays = localDayCount(w.current, c.timezone);
  const previousDays = localDayCount(w.previous, c.timezone);
  return { ...w, mode, basis: currentDays === previousDays ? "total" : "daily_average", currentDays, previousDays };
}

/** Add days to a YYYY-MM-DD calendar date (pure calendar arithmetic, timezone-free). */
export function shiftISODate(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export interface Mover {
  key: string | null;
  current: Paise; // in the comparison basis (total or per-day average)
  previous: Paise;
  difference: Paise;
  percent: number | null;
  status: "new" | "stopped" | "up" | "down" | "flat";
  currentTotal: Paise;
  previousTotal: Paise;
}

export interface CumulativePoint {
  day: number; // 1-based day index within the window
  current: Paise | null; // null once past the elapsed part of a partial current window
  previous: Paise | null;
  currentDate: string | null;
  previousDate: string | null;
}

export interface ComparisonResult {
  spec: CompareSpec;
  current: Totals;
  previous: Totals;
  /** Headline values in the comparison basis. */
  currentValue: Paise;
  previousValue: Paise;
  difference: Paise;
  percent: number | null;
  direction: "increase" | "decrease" | "unchanged";
  currentDailyAverage: Paise;
  previousDailyAverage: Paise;
  refundsDifference: Paise;
  previousHasData: boolean;
  categories: Mover[];
  merchants: Mover[];
  cumulative: CumulativePoint[];
}

function movers(txns: readonly SpendTxn[], spec: CompareSpec, keyOf: (t: SpendTxn) => string | null): Mover[] {
  const cur = new Map(breakdown(txns, spec.current, keyOf).map((r) => [r.key, r.net]));
  const prev = new Map(breakdown(txns, spec.previous, keyOf).map((r) => [r.key, r.net]));
  const keys = new Set([...cur.keys(), ...prev.keys()]);
  const norm = (v: Paise, days: number) => (spec.basis === "total" ? v : averageMinor(v, days));
  const out: Mover[] = [];
  for (const key of keys) {
    const currentTotal = cur.get(key) ?? 0;
    const previousTotal = prev.get(key) ?? 0;
    const current = norm(currentTotal, spec.currentDays);
    const previous = norm(previousTotal, spec.previousDays);
    const difference = current - previous;
    const status: Mover["status"] =
      previous <= 0 && current > 0 ? "new" : current <= 0 && previous > 0 ? "stopped" : difference > 0 ? "up" : difference < 0 ? "down" : "flat";
    out.push({ key, current, previous, difference, percent: previous > 0 ? percentChange(previous, current) : null, status, currentTotal, previousTotal });
  }
  return out.filter((m) => m.current !== 0 || m.previous !== 0).sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference));
}

/** Cumulative net spend by day index, both windows aligned on day 1. */
function cumulative(txns: readonly SpendTxn[], spec: CompareSpec, timezone: string): CumulativePoint[] {
  const perDay = (r: Range, days: number) => {
    const dates: string[] = [];
    let cursor = new Date(r.start.getTime() + 12 * 3600 * 1000);
    for (let i = 0; i < days; i++) {
      dates.push(toLocalISODate(cursor, timezone));
      cursor = new Date(cursor.getTime() + 24 * 3600 * 1000);
    }
    const index = new Map(dates.map((d, i) => [d, i]));
    const sums = new Array<number>(days).fill(0);
    for (const t of txns) {
      if (!isCounted(t) || !inRange(t, r)) continue;
      const i = index.get(toLocalISODate(t.occurredAt, timezone));
      if (i !== undefined) sums[i]! += t.kind === "expense" ? t.amountPaise : -t.amountPaise;
    }
    let run = 0;
    return { dates, cum: sums.map((v) => (run += v)) };
  };
  // Partial current period: draw the whole current period (the line visibly stops at today) and the
  // whole previous period for context. Complete periods: both windows in full.
  const cur = perDay(spec.current, spec.currentDays);
  const prevWindow = spec.isPartial ? spec.previousFull : spec.previous;
  const prev = perDay(prevWindow, localDayCount(prevWindow, timezone));
  const len = Math.max(spec.isPartial ? localDayCount(spec.currentFull, timezone) : spec.currentDays, prev.cum.length);
  return Array.from({ length: len }, (_, i) => ({
    day: i + 1,
    current: i < cur.cum.length ? cur.cum[i]! : null,
    previous: i < prev.cum.length ? prev.cum[i]! : null,
    currentDate: i < cur.dates.length ? cur.dates[i]! : null,
    previousDate: i < prev.dates.length ? prev.dates[i]! : null,
  }));
}

export function buildComparison(txns: readonly SpendTxn[], spec: CompareSpec, timezone: string): ComparisonResult {
  const current = totals(txns, spec.current);
  const previous = totals(txns, spec.previous);
  const currentDailyAverage = averageMinor(current.net, spec.currentDays);
  const previousDailyAverage = averageMinor(previous.net, spec.previousDays);
  const [currentValue, previousValue] = spec.basis === "total" ? [current.net, previous.net] : [currentDailyAverage, previousDailyAverage];
  const difference = currentValue - previousValue;
  return {
    spec, current, previous, currentValue, previousValue, difference,
    percent: previousValue > 0 ? percentChange(previousValue, currentValue) : null,
    direction: difference > 0 ? "increase" : difference < 0 ? "decrease" : "unchanged",
    currentDailyAverage, previousDailyAverage,
    refundsDifference: current.refunds - previous.refunds,
    previousHasData: previous.expenseCount + previous.refundCount > 0,
    categories: movers(txns, spec, (t) => t.categoryId),
    merchants: movers(txns, spec, (t) => t.merchantId),
    cumulative: cumulative(txns, spec, timezone),
  };
}

/** Earliest instant a comparison needs data from. */
export function compareFetchStart(spec: CompareSpec): Date {
  return new Date(Math.min(spec.previousFull.start.getTime(), spec.previous.start.getTime(), spec.current.start.getTime()));
}
