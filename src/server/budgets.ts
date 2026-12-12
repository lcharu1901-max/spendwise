import "server-only";
import { z } from "zod";
import { breakdown, totals } from "@/lib/analytics/summary";
import { budgetStatus, effectiveBudgets, monthParam, suggestBudget, type BudgetRow, type BudgetStatus, type EffectiveBudget } from "@/lib/budgets/budgets";
import { localDayCount, monthRange, parseLocalDate, toLocalISODate, type PeriodContext, type Range } from "@/lib/time/periods";
import { fetchTransactions, requestContext, type Supabase } from "./spend-data";

const budgetRow = z.object({
  id: z.string(), month: z.string(), category_id: z.string().nullable(), amount_paise: z.coerce.number(),
  is_recurring: z.boolean(), active: z.boolean(), alert_thresholds: z.array(z.number()),
});

/** Every budget row on or before `monthISO` (YYYY-MM-01). Budgets are few per user. */
export async function fetchBudgetRows(supabase: Supabase, monthISO: string): Promise<BudgetRow[]> {
  const { data, error } = await supabase
    .from("budgets").select("id, month, category_id, amount_paise, is_recurring, active, alert_thresholds")
    .lte("month", monthISO).order("month");
  if (error) throw new Error(`Could not load budgets (${error.code})`);
  return (data ?? []).map((raw) => {
    const r = budgetRow.parse(raw);
    return { id: r.id, month: r.month, categoryId: r.category_id, amountPaise: r.amount_paise, isRecurring: r.is_recurring, active: r.active, thresholds: r.alert_thresholds };
  });
}

/** Month range for a YYYY-MM-01 date in the user's timezone. */
function rangeForMonth(monthISO: string, c: PeriodContext): Range {
  const start = parseLocalDate(monthISO, c.timezone);
  return monthRange({ ...c, now: start });
}

/** Days in month and days touched so far relative to now (0 for future, all for past). */
function progress(r: Range, now: Date, tz: string): { days: number; elapsed: number } {
  const days = localDayCount(r, tz);
  if (now < r.start) return { days, elapsed: 0 };
  if (now >= r.end) return { days, elapsed: days };
  return { days, elapsed: localDayCount({ start: r.start, end: now }, tz) };
}

export interface BudgetLine {
  key: string; // category id or "overall"
  categoryId: string | null;
  name: string;
  icon: string | null;
  budget: EffectiveBudget;
  status: BudgetStatus;
}

export async function getBudgetsPage(searchParams: Record<string, string | string[] | undefined>) {
  const { profile, ctx, now, supabase } = await requestContext();
  const tz = ctx.timezone;
  const currentMonth = toLocalISODate(monthRange(ctx).start, tz);
  const raw = typeof searchParams.month === "string" ? monthParam(searchParams.month) : null;
  // Allow 24 months back and next month (for planning).
  const nextMonth = toLocalISODate(monthRange(ctx, 1).start, tz);
  const earliest = toLocalISODate(monthRange(ctx, -24).start, tz);
  const month = raw && raw >= earliest && raw <= nextMonth ? raw : currentMonth;

  const range = rangeForMonth(month, ctx);
  const historyStart = rangeForMonth(toLocalISODate(monthRange({ ...ctx, now: range.start }, -5).start, tz), ctx).start;
  const [rows, txns, cats] = await Promise.all([
    fetchBudgetRows(supabase, month),
    fetchTransactions(supabase, historyStart, range.end < now ? range.end : now),
    supabase.from("categories").select("id, name, icon, is_archived, sort_order").order("sort_order"),
  ]);
  if (cats.error) throw new Error(`Could not load categories (${cats.error.code})`);
  const categories = cats.data ?? [];
  const catById = new Map(categories.map((c) => [c.id, c]));

  const { days, elapsed } = progress(range, now, tz);
  const measured: Range = { start: range.start, end: range.end < now ? range.end : now < range.start ? range.start : now };
  const spentFor = (categoryId: string | null) =>
    totals(categoryId ? txns.filter((t) => t.categoryId === categoryId) : txns, measured).net;

  const lines: BudgetLine[] = effectiveBudgets(rows, month).map((b) => {
    const c = b.categoryId ? catById.get(b.categoryId) : null;
    return {
      key: b.categoryId ?? "overall", categoryId: b.categoryId,
      name: b.categoryId ? c?.name ?? "Unknown category" : "Monthly budget", icon: c?.icon ?? null,
      budget: b, status: budgetStatus(b.amountPaise, spentFor(b.categoryId), b.thresholds, days, elapsed),
    };
  });
  const overall = lines.find((l) => l.categoryId === null) ?? null;
  const categoryLines = lines.filter((l) => l.categoryId !== null).sort((a, b) => b.status.utilisation - a.status.utilisation);

  // Suggestions from the 3 complete months before the selected month.
  const prev3 = [-3, -2, -1].map((i) => monthRange({ ...ctx, now: range.start }, i));
  const suggestionFor = (categoryId: string | null) =>
    suggestBudget(prev3.map((r) => totals(categoryId ? txns.filter((t) => t.categoryId === categoryId) : txns, r).net));

  const budgeted = new Set(categoryLines.map((l) => l.categoryId));
  const unbudgeted = breakdown(txns, measured, (t) => t.categoryId)
    .filter((r) => r.key && !budgeted.has(r.key) && r.net > 0)
    .map((r) => ({ categoryId: r.key!, name: catById.get(r.key!)?.name ?? "Unknown", icon: catById.get(r.key!)?.icon ?? null, net: r.net, suggestion: suggestionFor(r.key) }));

  // Six-month history ending at the selected month (overall budget vs net spend).
  const history = await Promise.all([-5, -4, -3, -2, -1, 0].map(async (i) => {
    const r = monthRange({ ...ctx, now: range.start }, i);
    const m = toLocalISODate(r.start, tz);
    const eff = effectiveBudgets(rows.filter((x) => x.month <= m), m);
    const p = progress(r, now, tz);
    const upto: Range = { start: r.start, end: r.end < now ? r.end : now < r.start ? r.start : now };
    const net = totals(txns, upto).net;
    const ov = eff.find((b) => b.categoryId === null);
    const cat = eff.filter((b) => b.categoryId);
    const within = cat.filter((b) => totals(txns.filter((t) => t.categoryId === b.categoryId), upto).net <= b.amountPaise).length;
    return {
      month: m, net, budget: ov?.amountPaise ?? null, isPartial: p.elapsed > 0 && p.elapsed < p.days, isFuture: p.elapsed === 0,
      categoryBudgets: cat.length, categoriesWithin: within,
    };
  }));

  // Months before any spending or budget are "no data yet", not ₹0 (keep at least the selected month).
  const firstUseful = history.findIndex((h) => h.net !== 0 || h.budget !== null);
  const trimmedHistory = history.slice(firstUseful === -1 ? history.length - 1 : Math.min(firstUseful, history.length - 1));

  const alertsRes = await supabase.from("alerts")
    .select("id, severity, title, payload, created_at, read_at")
    .eq("kind", "budget_threshold").eq("payload->>month", month.slice(0, 7))
    .order("created_at", { ascending: false }).limit(20);

  return {
    profile, month, currentMonth, nextMonth, earliest, days, elapsed,
    overall, categoryLines, unbudgeted, history: trimmedHistory,
    overallSuggestion: suggestionFor(null),
    categories: categories.filter((c) => !c.is_archived).map((c) => ({ id: c.id, name: c.name })),
    alerts: alertsRes.data ?? [],
  };
}

/** Effective overall budget amount for the current month (Overview). */
export async function fetchOverallBudget(supabase: Supabase, monthISO: string): Promise<number | null> {
  const eff = effectiveBudgets(await fetchBudgetRows(supabase, monthISO), monthISO);
  return eff.find((b) => b.categoryId === null)?.amountPaise ?? null;
}
