import "server-only";
import { totals } from "@/lib/analytics/summary";
import { spendingTrend, TREND_EXCLUDED_SLUGS } from "@/lib/analytics/trend";
import { budgetStatus, effectiveBudgets } from "@/lib/budgets/budgets";
import { buildInsights, insightsFetchStart } from "@/lib/insights/rules";
import { baselineMonths, buildBaselines } from "@/lib/insights/savings";
import { localDayCount, monthRange, toLocalISODate, type PeriodContext } from "@/lib/time/periods";
import { fetchBudgetRows } from "./budgets";
import { fetchTransactions, requestContext, type Supabase } from "./spend-data";

/** Instant of the user's first counted transaction, or null when they have none. */
export async function fetchDataStart(supabase: Supabase): Promise<Date | null> {
  const { data, error } = await supabase.from("transactions").select("occurred_at")
    .eq("status", "completed").eq("is_excluded", false).order("occurred_at").limit(1);
  if (error) throw new Error(`Could not load transactions (${error.code})`);
  return data?.[0] ? new Date(data[0].occurred_at) : null;
}

export async function getInsights() {
  const { profile, ctx, now, supabase } = await requestContext();
  const tz = ctx.timezone;
  const [txns, cats, merchants, dataStart, rows] = await Promise.all([
    fetchTransactions(supabase, insightsFetchStart(ctx), now),
    supabase.from("categories").select("id, name, slug, icon, is_discretionary"),
    supabase.from("merchants").select("id, name"),
    fetchDataStart(supabase),
    fetchBudgetRows(supabase, toLocalISODate(monthRange(ctx).start, tz)),
  ]);
  for (const r of [cats, merchants]) if (r.error) throw new Error(`Could not load reference data (${r.error.code})`);
  const categories = (cats.data ?? []).map((c) => ({ id: c.id, name: c.name, slug: c.slug, icon: c.icon, isDiscretionary: c.is_discretionary }));

  const fixed = new Set(categories.filter((c) => (TREND_EXCLUDED_SLUGS as readonly string[]).includes(c.slug)).map((c) => c.id));
  const trend = spendingTrend(txns, ctx, dataStart, fixed);
  const month = monthRange(ctx);
  const days = localDayCount(month, tz);
  const elapsed = localDayCount({ start: month.start, end: now }, tz);
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const budgets = effectiveBudgets(rows, toLocalISODate(month.start, tz)).map((b) => ({
    categoryId: b.categoryId,
    name: b.categoryId ? catName.get(b.categoryId) ?? "Category" : "Monthly",
    status: budgetStatus(b.amountPaise, totals(b.categoryId ? txns.filter((t) => t.categoryId === b.categoryId) : txns, { start: month.start, end: now }).net, b.thresholds, days, elapsed),
  }));

  const insights = buildInsights({ ctx, currency: profile.currency, txns, categories, merchants: merchants.data ?? [], trend, budgets, dataStart });
  const months = baselineMonths(ctx as PeriodContext, dataStart);
  const baselines = buildBaselines(txns, months, categories, merchants.data ?? []);
  return {
    profile, insights, trend, baselines,
    baselineLabel: months.length ? `${toLocalISODate(months[0]!.start, tz).slice(0, 7)} to ${toLocalISODate(months.at(-1)!.start, tz).slice(0, 7)}` : null,
    hasData: txns.length > 0,
  };
}
