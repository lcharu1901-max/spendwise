/**
 * Month-end estimate: spend so far this month + the remaining days at the trailing 28-day daily average.
 *
 * Why not extrapolate the month-to-date pace? A single large early payment (rent on the 1st) multiplies
 * by ~30 on day one. The trailing 28 complete local days (always four of each weekday) spreads one-off
 * payments over a month-like window instead. It is an ESTIMATE and is labelled as such in the UI.
 */
import { averageMinor, type Paise } from "@/lib/money";
import {
  localDayCount, monthRange, parseLocalDate, toLocalISODate, type PeriodContext, type Range,
} from "@/lib/time/periods";
import { isCounted, inRange, totals, type SpendTxn } from "./summary";

export const TRAILING_DAYS = 28;
/** Fewer counted transactions than this in the trailing window → the estimate is shown as "too early". */
export const MIN_TRAILING_TXNS = 5;

export interface MonthEndEstimate {
  monthEnd: Paise;
  spentSoFar: Paise;
  trailingDailyAverage: Paise;
  remainingDays: number;
  reliable: boolean;
  trailing: Range;
}

function shiftISO(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The trailing window of complete local days ending at the start of today. */
export function trailingWindow(c: PeriodContext, days = TRAILING_DAYS): Range {
  const now = c.now ?? new Date();
  const today = toLocalISODate(now, c.timezone);
  return { start: parseLocalDate(shiftISO(today, -days), c.timezone), end: parseLocalDate(today, c.timezone) };
}

/** Null when the current month is already complete (never, in practice, for "this month"). */
export function monthEndEstimate(txns: readonly SpendTxn[], c: PeriodContext): MonthEndEstimate | null {
  const now = c.now ?? new Date();
  const month = monthRange(c);
  if (now.getTime() >= month.end.getTime()) return null;
  const soFar = totals(txns, { start: month.start, end: now });
  const trailing = trailingWindow(c);
  const trailingNet = totals(txns, trailing).net;
  const trailingDailyAverage = Math.max(0, averageMinor(trailingNet, TRAILING_DAYS));
  // Days after today (today is already partly in `soFar`).
  const remainingDays = Math.max(0, localDayCount(month, c.timezone) - localDayCount({ start: month.start, end: now }, c.timezone));
  const trailingCount = txns.filter((t) => t.kind === "expense" && isCounted(t) && inRange(t, trailing)).length;
  return {
    monthEnd: soFar.net + trailingDailyAverage * remainingDays,
    spentSoFar: soFar.net,
    trailingDailyAverage,
    remainingDays,
    reliable: trailingCount >= MIN_TRAILING_TXNS,
    trailing,
  };
}

/** Earliest instant the estimate needs rows from. */
export function estimateFetchStart(c: PeriodContext): Date {
  const t = trailingWindow(c).start;
  const m = monthRange(c).start;
  return t < m ? t : m;
}
