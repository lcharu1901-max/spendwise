/**
 * Spending calendar heatmap (pure): daily net spend for the last N complete+current weeks,
 * laid out as week columns × weekday rows starting on the user's week start. Intensity uses
 * quantile buckets of days WITH spending (0 = no spend), so one big rent day doesn't wash out the rest.
 */
import type { Paise } from "@/lib/money";
import { dailySeries, type SpendTxn } from "./summary";
import { weekRange, type PeriodContext } from "@/lib/time/periods";

export interface HeatCell { date: string; net: Paise; count: number; level: 0 | 1 | 2 | 3 | 4; future: boolean }

export function heatmap(txns: readonly SpendTxn[], c: PeriodContext, weeks = 26): { weeks: HeatCell[][]; thresholds: Paise[]; max: Paise; total: Paise } {
  const now = c.now ?? new Date();
  const start = weekRange(c, -(weeks - 1)).start;
  const end = weekRange(c, 0).end;
  const days = dailySeries(txns, { start, end }, c.timezone);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: c.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const positive = days.filter((d) => d.net > 0 && d.date <= today).map((d) => d.net).sort((a, b) => a - b);
  const q = (p: number) => positive.length ? positive[Math.floor(p * (positive.length - 1))]! : 0;
  const thresholds = [q(0.25), q(0.5), q(0.75)];
  const level = (v: number): HeatCell["level"] => (v <= 0 ? 0 : v <= thresholds[0]! ? 1 : v <= thresholds[1]! ? 2 : v <= thresholds[2]! ? 3 : 4);
  const cells: HeatCell[] = days.map((d) => ({ date: d.date, net: d.net, count: d.expenseCount, level: d.date > today ? 0 : level(d.net), future: d.date > today }));
  const out: HeatCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) out.push(cells.slice(i, i + 7));
  return { weeks: out, thresholds, max: positive.at(-1) ?? 0, total: positive.reduce((s, v) => s + v, 0) };
}
