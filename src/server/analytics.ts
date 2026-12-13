import "server-only";
import { z } from "zod";
import { buildComparison, compareFetchStart, compareSpec, COMPARE_MODES, type CompareMode } from "@/lib/analytics/compare";
import { resolveFilter } from "@/lib/analytics/filters";
import { monthEndEstimate, estimateFetchStart } from "@/lib/analytics/estimate";
import { categoryByMonth, monthlySeries, trimLeadingEmpty, weekdayPattern, weeklySeries } from "@/lib/analytics/periodic";
import { platformStats, previousWindow } from "@/lib/analytics/platforms";
import { breakdown, totals } from "@/lib/analytics/summary";
import { heatmap } from "@/lib/analytics/heatmap";
import { monthRange, weekRange } from "@/lib/time/periods";
import { fetchRefs, fetchTransactions, requestContext } from "./spend-data";

type SearchParams = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// ------------------------------------------------------------------ analytics ---
export type AnalyticsView = "weekly" | "monthly" | "calendar";

export async function getAnalytics(view: AnalyticsView) {
  const { profile, ctx, now, supabase } = await requestContext();
  const periodStart = view === "weekly" ? weekRange(ctx, -11).start : monthRange(ctx, -11).start;
  const trailingStart = estimateFetchStart(ctx);
  const from = trailingStart < periodStart ? trailingStart : periodStart;
  const [txns, refs] = await Promise.all([fetchTransactions(supabase, from, now), fetchRefs(supabase)]);

  if (view === "weekly") {
    const series = trimLeadingEmpty(weeklySeries(txns, ctx, 12));
    const current = series.at(-1)!;
    const previous = series.at(-2)!;
    return {
      view, profile, refs, series,
      pattern: weekdayPattern(txns, ctx, 8),
      categories: breakdown(txns, current.range, (t) => t.categoryId),
      previousCategories: breakdown(txns, previous.range, (t) => t.categoryId),
      hasData: txns.length > 0,
    };
  }
  const series = trimLeadingEmpty(monthlySeries(txns, ctx, 12));
  const last3 = series.slice(-3).map((p) => p.range);
  return {
    view, profile, refs, series,
    matrix: categoryByMonth(txns, last3, 8),
    matrixMonths: series.slice(-3).map((p) => ({ start: p.start, isPartial: p.isPartial })),
    categories: breakdown(txns, series.at(-1)!.range, (t) => t.categoryId),
    estimate: monthEndEstimate(txns, ctx),
    hasData: txns.length > 0,
  };
}

// ------------------------------------------------------------------ platforms ---
export async function getPlatforms(searchParams: SearchParams) {
  const { profile, ctx, now, supabase } = await requestContext();
  const filter = resolveFilter(searchParams, ctx);
  const previous = previousWindow(filter.period, filter.range, ctx);
  const trendRanges = Array.from({ length: 6 }, (_, i) => monthRange(ctx, -(5 - i)));
  const from = new Date(Math.min(previous.start.getTime(), trendRanges[0]!.start.getTime(), filter.range.start.getTime()));
  const [txns, refs] = await Promise.all([fetchTransactions(supabase, from, now), fetchRefs(supabase)]);
  return { profile, refs, filter, previous, summary: platformStats(txns, filter.range, previous, trendRanges, profile.timezone), trendMonths: trendRanges.map((r) => r.start) };
}

export async function getPlatformDetail(merchantId: string) {
  if (!z.uuid().safeParse(merchantId).success) return null;
  const { profile, ctx, now, supabase } = await requestContext();
  const merchant = await supabase.from("merchants").select("id, name, default_category_id").eq("id", merchantId).maybeSingle();
  if (merchant.error) throw new Error(`merchant: ${merchant.error.code}`);
  if (!merchant.data) return null;
  const start = monthRange(ctx, -11).start;
  const [txns, refs] = await Promise.all([fetchTransactions(supabase, start, now, { merchantId }), fetchRefs(supabase)]);
  const all = await fetchTransactions(supabase, monthRange(ctx, -1).start, now); // for share of total spend
  const series = monthlySeries(txns, ctx, 12);
  const month = buildComparison(txns, compareSpec("month", ctx), profile.timezone);
  const year = totals(txns, { start, end: now });
  const thisMonthAll = totals(all, monthRange(ctx, 0));
  return {
    profile, refs, merchant: merchant.data, series, month, year,
    shareOfMonth: thisMonthAll.net > 0 && month.current.net > 0 ? month.current.net / thisMonthAll.net : null,
    categories: breakdown(txns, { start, end: now }, (t) => t.categoryId),
    recent: txns.slice(0, 10),
  };
}

// ------------------------------------------------------------------ comparison ---
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const compareParams = z.object({
  mode: z.enum(COMPARE_MODES.map((m) => m.value) as [CompareMode, ...CompareMode[]]).catch("month"),
  aFrom: isoDate.optional().catch(undefined),
  aTo: isoDate.optional().catch(undefined),
  bFrom: isoDate.optional().catch(undefined),
  bTo: isoDate.optional().catch(undefined),
});

export async function getComparison(searchParams: SearchParams) {
  const { profile, ctx, now, supabase } = await requestContext();
  const p = compareParams.parse({
    mode: first(searchParams.mode), aFrom: first(searchParams.a_from), aTo: first(searchParams.a_to),
    bFrom: first(searchParams.b_from), bTo: first(searchParams.b_to),
  });
  let error: string | undefined;
  let spec;
  try {
    if (p.mode === "custom") {
      if (!p.aFrom || !p.aTo) throw new Error("Choose the dates to compare.");
      const sorted = (a: string, b: string) => (a <= b ? [a, b] : [b, a]) as [string, string];
      const [aFrom, aTo] = sorted(p.aFrom, p.aTo);
      const b = p.bFrom && p.bTo ? sorted(p.bFrom, p.bTo) : undefined;
      spec = compareSpec("custom", ctx, { aFrom, aTo, bFrom: b?.[0], bTo: b?.[1] });
    } else spec = compareSpec(p.mode, ctx);
  } catch (e) {
    error = e instanceof Error ? e.message : "Invalid comparison";
    spec = compareSpec("month", ctx);
  }
  const end = new Date(Math.max(now.getTime(), spec.current.end.getTime(), spec.previous.end.getTime()));
  const [txns, refs] = await Promise.all([fetchTransactions(supabase, compareFetchStart(spec), end), fetchRefs(supabase)]);
  return { profile, refs, result: buildComparison(txns, spec, profile.timezone), error, params: p };
}

/** Calendar heatmap: daily net spend for the last 26 weeks. */
export async function getHeatmap() {
  const { profile, ctx, now, supabase } = await requestContext();
  const start = weekRange(ctx, -25).start;
  const txns = await fetchTransactions(supabase, start, now);
  return { profile, weekStartsOn: ctx.weekStartsOn, ...heatmap(txns, ctx, 26) };
}
