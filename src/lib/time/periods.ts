/**
 * Timezone-aware period maths for analytics and the comparison engine.
 *
 * Every range is a half-open interval of instants [start, end) expressed as
 * JS Dates (absolute UTC instants). Boundaries are computed on the user's
 * local wall clock (IANA timezone), so "this week" for a user in Asia/Kolkata
 * starts at Monday 00:00 IST, regardless of server timezone.
 *
 * Comparison rule — equivalent elapsed periods:
 *   When the current period is incomplete (this week / this month to date),
 *   the previous period is cut to the SAME elapsed wall-clock offset. On
 *   Thursday 18:00 we compare Mon 00:00–Thu 18:00 against last week's
 *   Mon 00:00–Thu 18:00, never against a full previous week.
 *   For months, elapsed time is measured as (day-of-month, time-of-day). If the
 *   previous month is shorter (e.g. 31 March vs February), the previous window
 *   is clamped to the previous month's end and the result is flagged `clamped`.
 */
import { TZDate, tz } from "@date-fns/tz";
import {
  addDays, addMonths, addWeeks, differenceInCalendarDays, endOfDay, getDate,
  getDaysInMonth, startOfDay, startOfMonth, startOfWeek,
} from "date-fns";

export type WeekStartsOn = 0 | 1 | 2 | 3 | 4 | 5 | 6; // date-fns: 0 = Sunday, 1 = Monday

export interface Range {
  start: Date; // inclusive
  end: Date;   // exclusive
}

export interface PeriodContext {
  timezone: string;          // IANA, e.g. "Asia/Kolkata"
  weekStartsOn?: WeekStartsOn; // default Monday
  now?: Date;                // injectable for tests
}

export type PresetPeriod = "this_week" | "last_week" | "this_month" | "last_month" | "last_3_months";

/** ISO weekday stored in DB (1=Mon..7=Sun) -> date-fns weekStartsOn (0=Sun..6=Sat). */
export function isoToWeekStartsOn(iso: number): WeekStartsOn {
  return (iso % 7) as WeekStartsOn;
}

export function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function ctx(c: PeriodContext) {
  if (!isValidTimeZone(c.timezone)) throw new Error(`Invalid timezone: ${c.timezone}`);
  return { in: tz(c.timezone), weekStartsOn: c.weekStartsOn ?? 1, now: c.now ?? new Date() };
}

const plain = (d: Date | TZDate): Date => new Date(d.getTime());

export function weekRange(c: PeriodContext, offsetWeeks = 0): Range {
  const o = ctx(c);
  const start = addWeeks(startOfWeek(o.now, { in: o.in, weekStartsOn: o.weekStartsOn }), offsetWeeks, { in: o.in });
  return { start: plain(start), end: plain(addWeeks(start, 1, { in: o.in })) };
}

export function monthRange(c: PeriodContext, offsetMonths = 0): Range {
  const o = ctx(c);
  const start = addMonths(startOfMonth(o.now, { in: o.in }), offsetMonths, { in: o.in });
  return { start: plain(start), end: plain(addMonths(start, 1, { in: o.in })) };
}

/** Inclusive local-date range [from, to] (YYYY-MM-DD) -> instant range. */
export function customRange(c: PeriodContext, fromISODate: string, toISODate: string): Range {
  const o = ctx(c);
  const from = parseLocalDate(fromISODate, c.timezone);
  const to = parseLocalDate(toISODate, c.timezone);
  if (to.getTime() < from.getTime()) throw new Error("Range end is before start");
  return { start: plain(startOfDay(from, { in: o.in })), end: plain(addDays(startOfDay(to, { in: o.in }), 1, { in: o.in })) };
}

/** "2026-12-12" interpreted as local midnight in `zone`. */
export function parseLocalDate(isoDate: string, zone: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) throw new Error(`Invalid date: ${isoDate}`);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const local = new TZDate(y, mo - 1, d, zone);
  // Reject overflow such as 2026-02-30 (which Date would roll into March).
  if (local.getFullYear() !== y || local.getMonth() !== mo - 1 || local.getDate() !== d) {
    throw new Error(`Invalid date: ${isoDate}`);
  }
  return plain(startOfDay(local, { in: tz(zone) }));
}

/** Local calendar date (YYYY-MM-DD) of an instant in `zone`. */
export function toLocalISODate(d: Date, zone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function presetRange(preset: PresetPeriod, c: PeriodContext): Range {
  switch (preset) {
    case "this_week": return toNow(weekRange(c, 0), c);
    case "last_week": return weekRange(c, -1);
    case "this_month": return toNow(monthRange(c, 0), c);
    case "last_month": return monthRange(c, -1);
    case "last_3_months": {
      // Two full previous months + current month to date.
      const cur = monthRange(c, 0);
      return toNow({ start: monthRange(c, -2).start, end: cur.end }, c);
    }
  }
}

/** Truncate a range at `now` (for "to date" views). */
function toNow(r: Range, c: PeriodContext): Range {
  const now = c.now ?? new Date();
  return { start: r.start, end: new Date(Math.min(r.end.getTime(), Math.max(now.getTime(), r.start.getTime()))) };
}

/** Number of local calendar days touched by [start, end). Partial days count as one. */
export function localDayCount(r: Range, zone: string): number {
  if (r.end.getTime() <= r.start.getTime()) return 0;
  const o = { in: tz(zone) };
  const lastInstant = new Date(r.end.getTime() - 1);
  return differenceInCalendarDays(startOfDay(lastInstant, o), startOfDay(r.start, o), o) + 1;
}

/** Exact elapsed duration in fractional local days (handles 23/25-hour DST days). */
export function elapsedDays(r: Range, zone: string): number {
  if (r.end.getTime() <= r.start.getTime()) return 0;
  const o = { in: tz(zone) };
  const lastInstant = new Date(r.end.getTime() - 1);
  const lastDayStart = startOfDay(lastInstant, o);
  const fullDays = differenceInCalendarDays(lastDayStart, startOfDay(r.start, o), o);
  const dayLen = endOfDay(lastDayStart, o).getTime() + 1 - lastDayStart.getTime();
  return fullDays + (r.end.getTime() - lastDayStart.getTime()) / dayLen;
}

export interface ComparisonWindows {
  current: Range;
  previous: Range;
  /** Current period not finished: results are provisional, not definitive. */
  isPartial: boolean;
  /** Previous window was cut short because the previous period is shorter. */
  clamped: boolean;
  /** Full (untruncated) periods, for "x of y days elapsed" labels. */
  currentFull: Range;
  previousFull: Range;
}

/**
 * Week-to-date vs the same elapsed slice of the previous week.
 * `offsetWeeks` = 0 compares this week; -1 compares last week (complete) vs the week before.
 */
export function weekComparison(c: PeriodContext, offsetWeeks = 0): ComparisonWindows {
  const o = ctx(c);
  const currentFull = weekRange(c, offsetWeeks);
  const previousFull = weekRange(c, offsetWeeks - 1);
  const isPartial = o.now.getTime() < currentFull.end.getTime();
  if (!isPartial) return { current: currentFull, previous: previousFull, isPartial, clamped: false, currentFull, previousFull };
  // Same wall-clock offset: exactly one local week earlier (DST-safe via addWeeks in tz).
  const prevEnd = plain(addWeeks(o.now, -1, { in: o.in }));
  return {
    current: { start: currentFull.start, end: o.now },
    previous: { start: previousFull.start, end: prevEnd },
    isPartial, clamped: false, currentFull, previousFull,
  };
}

/** Month-to-date vs the same (day-of-month, time-of-day) slice of the previous month. */
export function monthComparison(c: PeriodContext, offsetMonths = 0): ComparisonWindows {
  const o = ctx(c);
  const currentFull = monthRange(c, offsetMonths);
  const previousFull = monthRange(c, offsetMonths - 1);
  const isPartial = o.now.getTime() < currentFull.end.getTime();
  if (!isPartial) return { current: currentFull, previous: previousFull, isPartial, clamped: false, currentFull, previousFull };

  const day = getDate(o.now, { in: o.in });
  const prevMonthDays = getDaysInMonth(previousFull.start, { in: o.in });
  const timeIntoDay = o.now.getTime() - startOfDay(o.now, { in: o.in }).getTime();
  let prevEnd: Date;
  let clamped = false;
  if (day > prevMonthDays) {
    prevEnd = previousFull.end; // e.g. 30 March vs February: whole of February
    clamped = true;
  } else {
    const prevDayStart = addDays(previousFull.start, day - 1, { in: o.in });
    prevEnd = new Date(Math.min(prevDayStart.getTime() + timeIntoDay, previousFull.end.getTime()));
  }
  return {
    current: { start: currentFull.start, end: o.now },
    previous: { start: previousFull.start, end: plain(prevEnd) },
    isPartial, clamped, currentFull, previousFull,
  };
}

/** The last `n` complete local weeks (oldest first), excluding the current week. */
export function lastCompleteWeeks(c: PeriodContext, n: number): Range[] {
  return Array.from({ length: n }, (_, i) => weekRange(c, -(n - i)));
}

/** The last `n` months including the current (oldest first). Current month is truncated at now. */
export function lastMonths(c: PeriodContext, n: number): Range[] {
  return Array.from({ length: n }, (_, i) => {
    const r = monthRange(c, -(n - 1 - i));
    return i === n - 1 ? toNow(r, c) : r;
  });
}

/** Percentage change. Returns null when the previous value is zero (no meaningful %). */
export function percentChange(previous: number, current: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}
