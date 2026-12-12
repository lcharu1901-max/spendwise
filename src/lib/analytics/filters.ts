/**
 * Dashboard date filter, carried in the URL: ?period=this_month | this_week | last_month
 * | last_3_months | custom&from=YYYY-MM-DD&to=YYYY-MM-DD. Invalid input falls back to this month.
 */
import { z } from "zod";
import { customRange, localDayCount, presetRange, type PeriodContext, type PresetPeriod, type Range } from "@/lib/time/periods";

export const PERIOD_OPTIONS = [
  { value: "this_week", label: "This week" },
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "last_3_months", label: "Last 3 months" },
  { value: "custom", label: "Custom" },
] as const;

export type PeriodValue = (typeof PERIOD_OPTIONS)[number]["value"];
export const MAX_CUSTOM_DAYS = 366 * 2;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schema = z.object({
  period: z.enum(PERIOD_OPTIONS.map((o) => o.value) as [PeriodValue, ...PeriodValue[]]).catch("this_month"),
  from: isoDate.optional().catch(undefined),
  to: isoDate.optional().catch(undefined),
});

export interface ResolvedFilter {
  period: PeriodValue;
  range: Range;
  label: string;
  from?: string;
  to?: string;
  error?: string;
}

type SearchParams = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const DATE_FMT = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(iso + "T00:00:00Z"));

export function resolveFilter(params: SearchParams, ctx: PeriodContext): ResolvedFilter {
  const p = schema.parse({ period: first(params.period), from: first(params.from), to: first(params.to) });
  const fallback = (error?: string): ResolvedFilter => ({
    period: "this_month", range: presetRange("this_month", ctx), label: "This month", error,
  });

  if (p.period !== "custom") {
    const label = PERIOD_OPTIONS.find((o) => o.value === p.period)!.label;
    return { period: p.period, range: presetRange(p.period as PresetPeriod, ctx), label };
  }
  if (!p.from || !p.to) return fallback("Choose both a start and an end date.");
  try {
    const range = customRange(ctx, p.from, p.to);
    if (localDayCount(range, ctx.timezone) > MAX_CUSTOM_DAYS) return fallback("Custom ranges are limited to two years.");
    const now = ctx.now ?? new Date();
    if (range.start.getTime() > now.getTime()) return fallback("That range is in the future.");
    const clipped = { start: range.start, end: new Date(Math.min(range.end.getTime(), now.getTime())) };
    return { period: "custom", range: clipped, from: p.from, to: p.to, label: `${DATE_FMT(p.from)} – ${DATE_FMT(p.to)}` };
  } catch {
    return fallback("That date range isn't valid.");
  }
}
