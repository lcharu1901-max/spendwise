/**
 * Savings-goal progress (pure). No income is involved anywhere:
 * - manual goals: the sum of amounts the user says they set aside;
 * - spending-reduction goals: for each COMPLETE month after the goal started, the measured drop in
 *   net spend for the goal's scope below the recorded baseline (never negative). This is an actual,
 *   measured reduction — distinct from the potential savings shown in Insights.
 */
import type { Paise } from "@/lib/money";

export interface MonthMeasure { month: string; net: Paise } // month = YYYY-MM-01

export function measuredReductions(baselineMonthly: Paise, months: readonly MonthMeasure[]): { month: string; net: Paise; reduction: Paise }[] {
  return months.map((m) => ({ ...m, reduction: Math.max(0, baselineMonthly - m.net) }));
}

export interface GoalProgress {
  saved: Paise;
  target: Paise;
  ratio: number;          // 0..1+
  remaining: Paise;
  /** Average saved per month so far (null until a month has passed). */
  monthlyPace: Paise | null;
  /** Estimated completion month (YYYY-MM-01) at the current pace; null when pace is 0 or unknown. */
  estimatedCompletion: string | null;
  /** Needed per month from now to hit target_date; null without a target date or when past it. */
  neededPerMonth: Paise | null;
  achieved: boolean;
}

function monthsBetween(fromISO: string, toISO: string): number {
  const a = new Date(`${fromISO}T00:00:00Z`), b = new Date(`${toISO}T00:00:00Z`);
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
}
function addMonths(iso: string, n: number): string {
  const d = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * @param startedOn goal creation date (YYYY-MM-DD); @param today user's local date (YYYY-MM-DD)
 */
export function goalProgress(target: Paise, saved: Paise, startedOn: string, today: string, targetDate: string | null): GoalProgress {
  const elapsed = Math.max(0, monthsBetween(startedOn, today));
  const monthlyPace = elapsed >= 1 ? Math.round(saved / elapsed) : null;
  const remaining = Math.max(0, target - saved);
  const achieved = saved >= target;
  const estimatedCompletion = achieved ? null : monthlyPace && monthlyPace > 0 ? addMonths(today, Math.ceil(remaining / monthlyPace)) : null;
  const left = targetDate ? monthsBetween(today, targetDate) + 1 : null; // include the current month
  return {
    saved, target, ratio: target > 0 ? saved / target : 0, remaining, monthlyPace, estimatedCompletion,
    neededPerMonth: !achieved && left !== null && left > 0 ? Math.ceil(remaining / left) : null,
    achieved,
  };
}
