/**
 * Builds the Overview dashboard view model from raw rows. Pure: the same
 * function serves the real page (Supabase rows) and the dev preview (labelled
 * fixtures), so what you see in preview is exactly what production computes.
 * Output is plain JSON (ISO strings, integer paise) safe to pass to Client Components.
 */
import { averageMinor, type CurrencyCode, type Paise } from "@/lib/money";
import {
  lastMonths, localDayCount, monthComparison, monthRange, toLocalISODate,
  weekComparison, weekRange, type PeriodContext, type Range,
} from "@/lib/time/periods";
import { monthEndEstimate, estimateFetchStart } from "./estimate";
import { breakdown, compareTotals, totals, type PeriodComparison, type SpendTxn, type Totals } from "./summary";

export interface CategoryRef { id: string; name: string; icon: string | null; color: string | null }
export interface MerchantRef { id: string; name: string }
export interface PaymentMethodRef { id: string; name: string }

export interface OverviewTxn extends SpendTxn {
  description: string;
  paymentMethodId: string | null;
}

export interface OverviewInput {
  ctx: Required<Pick<PeriodContext, "timezone" | "now">> & Pick<PeriodContext, "weekStartsOn">;
  currency: CurrencyCode;
  txns: readonly OverviewTxn[];
  categories: readonly CategoryRef[];
  merchants: readonly MerchantRef[];
  paymentMethods: readonly PaymentMethodRef[];
  /** Overall monthly budget effective for the current month, if any. */
  monthlyBudgetPaise: Paise | null;
  /** Range the breakdown sections are filtered to. */
  filter: { range: Range; label: string };
}

export interface KpiComparison {
  current: Totals;
  previous: Totals;
  comparison: PeriodComparison;
  isPartial: boolean;
  clamped: boolean;
  /** e.g. "12 of 31 days" */
  progressLabel: string | null;
}

export interface RankedRow {
  id: string | null;
  name: string;
  icon: string | null;
  net: Paise;
  gross: Paise;
  refunds: Paise;
  count: number;
  share: number | null;
  averageExpense: Paise;
}

export interface OverviewData {
  currency: CurrencyCode;
  timezone: string;
  generatedAt: string;
  hasAnyData: boolean;
  thisMonth: KpiComparison;
  lastMonth: Totals;
  thisWeek: KpiComparison;
  lastWeek: Totals;
  dailyAverage: { thisMonth: Paise; days: number };
  projection: { monthEnd: Paise; reliable: boolean } | null;
  budget: {
    amount: Paise; spent: Paise; utilisation: number; level: "ok" | "70" | "85" | "100";
    /** Local days left in the month, including today. */
    daysRemaining: number;
    /** Remaining budget spread evenly over the remaining days (rounded down to a paisa). 0 when over budget. */
    dailyAllowance: Paise;
  } | null;
  sixMonthTrend: { month: string; label: string; net: Paise; gross: Paise; refunds: Paise; partial: boolean }[];
  filter: { label: string; start: string; end: string; totals: Totals; days: number };
  categories: RankedRow[];
  topPlatforms: RankedRow[];
  recent: {
    id: string; occurredAt: string; description: string; amountPaise: Paise; kind: SpendTxn["kind"];
    status: SpendTxn["status"]; isExcluded: boolean;
    merchant: string | null; category: string | null; categoryIcon: string | null; paymentMethod: string | null;
  }[];
}

const MONTH_LABEL = (iso: string, timezone: string) =>
  new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: timezone }).format(new Date(iso));

export function buildOverview(input: OverviewInput): OverviewData {
  const { ctx, txns, currency } = input;
  const tz = ctx.timezone;

  // --- KPIs: fixed calendar periods, independent of the breakdown filter ---
  const mc = monthComparison(ctx);
  const wc = weekComparison(ctx);
  const thisMonthT = totals(txns, mc.current);
  const prevMonthSameT = totals(txns, mc.previous);
  const thisWeekT = totals(txns, wc.current);
  const prevWeekSameT = totals(txns, wc.previous);
  const monthDays = localDayCount(mc.currentFull, tz);
  const weekDays = localDayCount(wc.currentFull, tz);
  const monthElapsedDays = localDayCount(mc.current, tz);
  const weekElapsedDays = localDayCount(wc.current, tz);

  const thisMonth: KpiComparison = {
    current: thisMonthT,
    previous: prevMonthSameT,
    comparison: compareTotals(prevMonthSameT, thisMonthT, localDayCount(mc.previous, tz), monthElapsedDays),
    isPartial: mc.isPartial,
    clamped: mc.clamped,
    progressLabel: mc.isPartial ? `${monthElapsedDays} of ${monthDays} days` : null,
  };
  const thisWeek: KpiComparison = {
    current: thisWeekT,
    previous: prevWeekSameT,
    comparison: compareTotals(prevWeekSameT, thisWeekT, localDayCount(wc.previous, tz), weekElapsedDays),
    isPartial: wc.isPartial,
    clamped: false,
    progressLabel: wc.isPartial ? `${weekElapsedDays} of ${weekDays} days` : null,
  };

  // Month-end estimate: spend so far + remaining days at the trailing 28-day daily average (see estimate.ts).
  const est = monthEndEstimate(txns, ctx);
  const projection = mc.isPartial && est ? { monthEnd: est.monthEnd, reliable: est.reliable } : null;

  let budget: OverviewData["budget"] = null;
  if (input.monthlyBudgetPaise && input.monthlyBudgetPaise > 0) {
    const utilisation = thisMonthT.net / input.monthlyBudgetPaise;
    budget = {
      amount: input.monthlyBudgetPaise,
      spent: thisMonthT.net,
      utilisation,
      level: utilisation >= 1 ? "100" : utilisation >= 0.85 ? "85" : utilisation >= 0.7 ? "70" : "ok",
      daysRemaining: monthDays - monthElapsedDays + 1,
      dailyAllowance: Math.floor(Math.max(0, input.monthlyBudgetPaise - thisMonthT.net) / (monthDays - monthElapsedDays + 1)),
    };
  }

  const sixMonthTrend = lastMonths(ctx, 6).map((r, i, all) => {
    const t = totals(txns, r);
    const month = toLocalISODate(r.start, tz).slice(0, 7);
    return {
      month,
      label: MONTH_LABEL(r.start.toISOString(), tz),
      net: t.net, gross: t.gross, refunds: t.refunds,
      partial: i === all.length - 1 && mc.isPartial,
    };
  });

  // --- Filtered breakdowns ---
  const f = input.filter.range;
  const catById = new Map(input.categories.map((c) => [c.id, c]));
  const merchById = new Map(input.merchants.map((m) => [m.id, m]));
  const pmById = new Map(input.paymentMethods.map((p) => [p.id, p]));

  const categories: RankedRow[] = breakdown(txns, f, (t) => t.categoryId).map((r) => ({
    id: r.key,
    name: r.key ? catById.get(r.key)?.name ?? "Unknown category" : "Uncategorised",
    icon: r.key ? catById.get(r.key)?.icon ?? null : null,
    net: r.net, gross: r.gross, refunds: r.refunds, count: r.expenseCount, share: r.share, averageExpense: r.averageExpense,
  }));

  const topPlatforms: RankedRow[] = breakdown(txns, f, (t) => t.merchantId)
    .filter((r) => r.key !== null && r.net > 0)
    .slice(0, 5)
    .map((r) => ({
      id: r.key, name: merchById.get(r.key!)?.name ?? "Unknown merchant", icon: null,
      net: r.net, gross: r.gross, refunds: r.refunds, count: r.expenseCount, share: r.share, averageExpense: r.averageExpense,
    }));

  const recent = txns
    .filter((t) => t.occurredAt.getTime() < f.end.getTime() && t.occurredAt.getTime() >= f.start.getTime())
    .toSorted((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
    .slice(0, 8)
    .map((t) => ({
      id: t.id,
      occurredAt: t.occurredAt.toISOString(),
      description: t.description,
      amountPaise: t.amountPaise,
      kind: t.kind,
      status: t.status,
      isExcluded: t.isExcluded,
      merchant: t.merchantId ? merchById.get(t.merchantId)?.name ?? null : null,
      category: t.categoryId ? catById.get(t.categoryId)?.name ?? null : null,
      categoryIcon: t.categoryId ? catById.get(t.categoryId)?.icon ?? null : null,
      paymentMethod: t.paymentMethodId ? pmById.get(t.paymentMethodId)?.name ?? null : null,
    }));

  return {
    currency,
    timezone: tz,
    generatedAt: ctx.now.toISOString(),
    hasAnyData: txns.length > 0,
    thisMonth,
    lastMonth: totals(txns, monthRange(ctx, -1)),
    thisWeek,
    lastWeek: totals(txns, weekRange(ctx, -1)),
    dailyAverage: { thisMonth: averageMinor(thisMonthT.net, monthElapsedDays), days: monthElapsedDays },
    projection,
    budget,
    sixMonthTrend,
    filter: {
      label: input.filter.label,
      start: f.start.toISOString(),
      end: f.end.toISOString(),
      totals: totals(txns, f),
      days: localDayCount(f, tz),
    },
    categories,
    topPlatforms,
    recent,
  };
}

/** Earliest instant the overview needs rows from (6-month trend start or filter start). */
export function overviewFetchStart(ctx: OverviewInput["ctx"], filter: Range): Date {
  const sixStart = lastMonths(ctx, 6)[0]!.start;
  return new Date(Math.min(sixStart.getTime(), filter.start.getTime(), weekRange(ctx, -1).start.getTime(), estimateFetchStart(ctx).getTime()));
}
