/**
 * Spending trend over the last 4 complete weeks: Improving / Worsening / Stable.
 *
 * Measured on DAILY AVERAGE net spend per week, so a week cut short by the start of your data
 * (first transaction mid-week) is not mistaken for a drop. Classification:
 *   - least-squares slope of the weekly daily averages, relative to their mean (%/week);
 *   - consistency: at least 2 of the 3 week-on-week moves go the same way as the slope.
 *   - shift: the later half of the weeks must differ from the earlier half by ≥ 10 % in the same
 *     direction (filters alternating noise such as 3-then-4 shopping trips a week).
 *   ≤ −5 %/week, consistent and shifted → Improving; ≥ +5 %/week, consistent and shifted → Worsening;
 *   else Stable.
 * Fixed monthly obligations (rent, bills, education fees — `TREND_EXCLUDED_SLUGS`) are left out: they
 * land in one week of each month and would make every fourth week look like a spike.
 * Fewer than 3 weeks with data → "insufficient". Lower spending is "Improving" (expense-only app).
 */
import { averageMinor, type Paise } from "@/lib/money";
import { lastCompleteWeeks, localDayCount, percentChange, toLocalISODate, type PeriodContext } from "@/lib/time/periods";
import { totals, type SpendTxn } from "./summary";

export const TREND_WEEKS = 4;
export const TREND_THRESHOLD = 0.05;
export const TREND_MIN_SHIFT = 0.1;
/** Category slugs excluded from the trend (fixed monthly obligations). */
export const TREND_EXCLUDED_SLUGS = ["rent-housing", "bills-utilities", "education"] as const;

export type TrendStatus = "improving" | "worsening" | "stable" | "insufficient";

export interface TrendWeek {
  start: string; // local YYYY-MM-DD
  end: string;   // local YYYY-MM-DD (last day)
  net: Paise;
  days: number;  // days with data coverage (7, or fewer for the week your data starts)
  dailyAverage: Paise | null; // null = before your data starts
}

export interface Trend {
  status: TrendStatus;
  weeks: TrendWeek[];
  /** Slope relative to the mean daily average, in % per week; null when insufficient. */
  slopePercentPerWeek: number | null;
  /** % change in daily average from the first to the last week with data. */
  firstToLastPercent: number | null;
  /** Week-on-week moves in the slope's direction, out of the moves available. */
  consistentMoves: number;
  totalMoves: number;
}

/**
 * @param dataStart instant of the user's first counted transaction (or account creation); weeks
 *        before it have no data. Pass null when unknown (every week counts as covered).
 */
export function spendingTrend(allTxns: readonly SpendTxn[], c: PeriodContext, dataStart: Date | null, excludeCategoryIds: ReadonlySet<string> = new Set()): Trend {
  const tz = c.timezone;
  const txns = excludeCategoryIds.size ? allTxns.filter((t) => !t.categoryId || !excludeCategoryIds.has(t.categoryId)) : allTxns;
  const weeks: TrendWeek[] = lastCompleteWeeks(c, TREND_WEEKS).map((r) => {
    const start = toLocalISODate(r.start, tz);
    const end = toLocalISODate(new Date(r.end.getTime() - 1), tz);
    const net = totals(txns, r).net;
    if (dataStart && dataStart.getTime() >= r.end.getTime()) return { start, end, net, days: 0, dailyAverage: null };
    const from = dataStart && dataStart > r.start ? dataStart : r.start;
    const days = localDayCount({ start: from, end: r.end }, tz);
    return { start, end, net, days, dailyAverage: averageMinor(net, days) };
  });

  const pts = weeks.flatMap((w, i) => (w.dailyAverage === null ? [] : [{ x: i, y: w.dailyAverage }]));
  const base = { weeks, consistentMoves: 0, totalMoves: Math.max(0, pts.length - 1) };
  if (pts.length < 3) return { ...base, status: "insufficient", slopePercentPerWeek: null, firstToLastPercent: null };

  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p.x, 0) / n;
  const my = pts.reduce((s, p) => s + p.y, 0) / n;
  const sxx = pts.reduce((s, p) => s + (p.x - mx) ** 2, 0);
  const sxy = pts.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0);
  const slope = sxx ? sxy / sxx : 0;
  const rel = my > 0 ? slope / my : 0;
  const dir = Math.sign(slope);
  const moves = pts.slice(1).map((p, i) => Math.sign(p.y - pts[i]!.y));
  const consistentMoves = dir === 0 ? 0 : moves.filter((m) => m === dir).length;
  const half = Math.floor(n / 2);
  const avg = (xs: { y: number }[]) => xs.reduce((s, p) => s + p.y, 0) / xs.length;
  const early = avg(pts.slice(0, half)), later = avg(pts.slice(n - half));
  const shift = early > 0 ? (later - early) / early : later > 0 ? 1 : 0;
  const consistent = consistentMoves >= 2 && Math.sign(shift) === dir && Math.abs(shift) >= TREND_MIN_SHIFT;

  const status: TrendStatus =
    rel <= -TREND_THRESHOLD && consistent ? "improving" : rel >= TREND_THRESHOLD && consistent ? "worsening" : "stable";
  return {
    ...base, status, consistentMoves,
    slopePercentPerWeek: rel * 100,
    firstToLastPercent: percentChange(pts[0]!.y, pts.at(-1)!.y),
  };
}
