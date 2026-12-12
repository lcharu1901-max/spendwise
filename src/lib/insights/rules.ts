/**
 * Rule-based insights engine (pure, deterministic).
 *
 * Every number in an insight is computed here from the user's own counted transactions. Optional
 * LLM text may later rephrase an insight but never computes or changes these figures.
 * Potential savings are labelled POTENTIAL and carry the assumption used.
 * Each rule has minimum-evidence guards so sparse data produces no insight rather than a wrong one.
 */
import { averageMinor, formatMoney, type CurrencyCode, type Paise } from "@/lib/money";
import {
  lastCompleteWeeks, localDayCount, monthRange, percentChange, toLocalISODate,
  type PeriodContext, type Range,
} from "@/lib/time/periods";
import { breakdown, isCounted, inRange, totals, type SpendTxn } from "@/lib/analytics/summary";
import type { Trend } from "@/lib/analytics/trend";
import type { BudgetStatus } from "@/lib/budgets/budgets";
import { baselineMonths, potentialSavings } from "./savings";

export type InsightSeverity = "positive" | "info" | "notice" | "warning";
export type InsightRule =
  | "trend" | "budget_pace" | "budget_over" | "category_spike" | "food_delivery_frequency"
  | "small_repeat" | "large_transaction" | "weekend_share" | "late_night" | "short_rides" | "merchant_concentration";

export interface InsightMetric { label: string; value: string }

export interface Insight {
  id: string; // stable: rule + subject
  rule: InsightRule;
  severity: InsightSeverity;
  title: string;
  body: string;
  metrics: InsightMetric[];
  /** POTENTIAL monthly saving under `assumption`; never an actual saving. */
  potential?: { monthly: Paise; yearly: Paise; assumption: string };
  /** Link to the transactions behind the insight. */
  href?: string;
}

export interface InsightInput {
  ctx: Required<Pick<PeriodContext, "timezone" | "now">> & Pick<PeriodContext, "weekStartsOn">;
  currency: CurrencyCode;
  txns: readonly SpendTxn[];
  categories: readonly { id: string; name: string; slug: string; isDiscretionary: boolean }[];
  merchants: readonly { id: string; name: string }[];
  trend: Trend;
  budgets: readonly { categoryId: string | null; name: string; status: BudgetStatus }[];
  dataStart: Date | null;
}

/** Earliest instant the engine needs rows from. */
export function insightsFetchStart(c: PeriodContext): Date {
  const a = monthRange(c, -3).start;
  const b = lastCompleteWeeks(c, 13)[0]!.start;
  return a < b ? a : b;
}

const SEVERITY_ORDER: Record<InsightSeverity, number> = { warning: 0, notice: 1, info: 2, positive: 3 };
const pct = (v: number) => `${Math.round(Math.abs(v))}%`;

function localHour(d: Date, tz: string): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(d));
}
function localWeekday(d: Date, tz: string): number {
  const w = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(d);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(w);
}
function txnsHref(params: Record<string, string>): string {
  return `/transactions?${new URLSearchParams(params).toString()}`;
}

export function buildInsights(input: InsightInput): Insight[] {
  const { ctx, currency, trend } = input;
  const tz = ctx.timezone;
  const money = (v: Paise) => formatMoney(v, currency, { decimals: false });
  const txns = input.txns.filter(isCounted);
  const expenses = txns.filter((t) => t.kind === "expense");
  const out: Insight[] = [];
  const cat = new Map(input.categories.map((c) => [c.id, c]));
  const merch = new Map(input.merchants.map((m) => [m.id, m]));
  const bySlug = new Map(input.categories.map((c) => [c.slug, c]));

  const now = ctx.now;
  const today = toLocalISODate(now, tz);
  const last28: Range = { start: new Date(now.getTime() - 28 * 86400000), end: now };
  const last28From = toLocalISODate(last28.start, tz);
  const weeks28 = 4;
  const enoughHistory = !input.dataStart || now.getTime() - input.dataStart.getTime() >= 21 * 86400000;

  // 1. Trend --------------------------------------------------------------------------------
  if (trend.status === "worsening" || trend.status === "improving") {
    const w = trend.weeks.filter((x) => x.dailyAverage !== null);
    const first = w[0]!, last = w.at(-1)!;
    const up = trend.status === "worsening";
    out.push({
      id: "trend", rule: "trend", severity: up ? "warning" : "positive",
      title: up ? "Spending is trending up" : "Spending is trending down",
      body: `Over the last ${w.length} complete weeks your daily average went from ${money(first.dailyAverage!)} to ${money(last.dailyAverage!)}`
        + ` (${trend.consistentMoves} of ${trend.totalMoves} weeks moved ${up ? "up" : "down"}).`,
      metrics: [
        { label: "Change per week", value: `${up ? "+" : "−"}${pct(trend.slopePercentPerWeek ?? 0)}` },
        { label: "Latest week", value: `${money(last.dailyAverage!)}/day` },
      ],
    });
  }

  // 2. Budgets --------------------------------------------------------------------------------
  const monthFrom = toLocalISODate(monthRange(ctx).start, tz);
  for (const b of input.budgets) {
    const s = b.status;
    const subject = b.categoryId ?? "overall";
    const href = txnsHref({ ...(b.categoryId ? { category: b.categoryId } : {}), from: monthFrom, to: today });
    if (s.level === "100") {
      out.push({
        id: `budget_over:${subject}`, rule: "budget_over", severity: "warning",
        title: `${b.name} budget exceeded`,
        body: `${money(s.spent)} spent against a ${money(s.amount)} budget this month — ${money(s.over)} over.`,
        metrics: [{ label: "Used", value: pct(s.utilisation * 100) }], href,
      });
    } else if (s.expectedByNow !== null && s.daysRemaining !== null && s.expectedByNow > 0 && s.spent > s.expectedByNow * 1.15 && s.spent - s.expectedByNow >= 50000) {
      out.push({
        id: `budget_pace:${subject}`, rule: "budget_pace", severity: "notice",
        title: `${b.name} budget is running ahead of pace`,
        body: `${money(s.spent)} spent so far; an even pace would be ${money(s.expectedByNow)} by today. `
          + `To stay within budget, keep to about ${money(s.dailyAllowance ?? 0)} a day for the remaining ${s.daysRemaining} days.`,
        metrics: [{ label: "Used", value: pct(s.utilisation * 100) }, { label: "Left", value: money(s.remaining) }], href,
      });
    }
  }

  // 3. Category spikes (this month per day vs previous complete months per day) ---------------
  const month = monthRange(ctx);
  const monthSoFar: Range = { start: month.start, end: now };
  const elapsed = localDayCount(monthSoFar, tz);
  const base = baselineMonths(ctx, input.dataStart);
  if (elapsed >= 7 && base.length) {
    const baseSpan: Range = { start: base[0]!.start, end: base.at(-1)!.end };
    const baseDays = base.reduce((s, r) => s + localDayCount(r, tz), 0);
    const baseRows = new Map(breakdown(txns, baseSpan, (t) => t.categoryId).map((r) => [r.key, r]));
    for (const r of breakdown(txns, monthSoFar, (t) => t.categoryId)) {
      const c = r.key ? cat.get(r.key) : undefined;
      const prev = baseRows.get(r.key);
      if (!c || !prev || prev.net <= 0 || r.net <= 0) continue;
      const curDaily = r.net / elapsed, prevDaily = prev.net / baseDays;
      const change = percentChange(prevDaily, curDaily)!;
      const extraSoFar = Math.round((curDaily - prevDaily) * elapsed);
      if (change >= 30 && extraSoFar >= 100000 && r.expenseCount >= 2) {
        out.push({
          id: `category_spike:${c.id}`, rule: "category_spike", severity: "notice",
          title: `${c.name} is up ${pct(change)} this month`,
          body: `${money(Math.round(curDaily))} a day so far this month vs ${money(Math.round(prevDaily))} a day over the previous `
            + `${base.length === 1 ? "month" : `${base.length} months`} — about ${money(extraSoFar)} more than usual so far.`,
          metrics: [{ label: "This month", value: money(r.net) }, { label: "Days so far", value: String(elapsed) }],
          href: txnsHref({ category: c.id, from: monthFrom, to: today }),
        });
      }
    }
  }

  // 4. Food delivery frequency -----------------------------------------------------------------
  const food = bySlug.get("food-delivery");
  if (food && enoughHistory) {
    const orders = expenses.filter((t) => t.categoryId === food.id && inRange(t, last28));
    if (orders.length >= 8) {
      const t = totals(txns.filter((x) => x.categoryId === food.id), last28);
      const avgOrder = averageMinor(t.gross, t.expenseCount);
      const perWeek = orders.length / weeks28;
      const p = potentialSavings({ monthlyAverage: Math.round((t.net * 30.4375) / 28), averageOrder: avgOrder }, { mode: "orders", fewerPerWeek: 1 });
      out.push({
        id: "food_delivery_frequency", rule: "food_delivery_frequency", severity: "info",
        title: `About ${perWeek.toFixed(perWeek < 10 ? 1 : 0)} food delivery orders a week`,
        body: `${orders.length} orders in the last 28 days, averaging ${money(avgOrder)} each (${money(t.net)} in total).`,
        metrics: [{ label: "Orders / week", value: perWeek.toFixed(1) }, { label: "Average order", value: money(avgOrder) }],
        potential: { ...p, assumption: "one fewer order a week at your average order value" },
        href: txnsHref({ category: food.id, from: last28From, to: today }),
      });
    }
  }

  // 5. Small repeat purchases at one merchant ---------------------------------------------------
  if (enoughHistory) {
    for (const r of breakdown(txns, last28, (t) => t.merchantId)) {
      const m = r.key ? merch.get(r.key) : undefined;
      if (!m || r.expenseCount < 8 || r.averageExpense > 30000 || r.net < 100000) continue;
      const p = potentialSavings({ monthlyAverage: Math.round((r.net * 30.4375) / 28), averageOrder: r.averageExpense }, { mode: "percent", percent: 50 });
      out.push({
        id: `small_repeat:${m.id}`, rule: "small_repeat", severity: "info",
        title: `Frequent small purchases at ${m.name}`,
        body: `${r.expenseCount} purchases averaging ${money(r.averageExpense)} in the last 28 days add up to ${money(r.net)}.`,
        metrics: [{ label: "Purchases", value: String(r.expenseCount) }, { label: "Total", value: money(r.net) }],
        potential: { ...p, assumption: "half as many of these purchases" },
        href: txnsHref({ merchant: m.id, from: last28From, to: today }),
      });
    }
  }

  // 6. Unusually large transactions (vs that category's median over the last 90 days) ----------
  const recent14 = new Date(now.getTime() - 14 * 86400000);
  const ninety = new Date(now.getTime() - 90 * 86400000);
  const byCat = new Map<string, number[]>();
  for (const t of expenses) {
    if (!t.categoryId || t.occurredAt < ninety || t.occurredAt >= recent14) continue;
    (byCat.get(t.categoryId) ?? byCat.set(t.categoryId, []).get(t.categoryId)!).push(t.amountPaise);
  }
  const large = expenses
    .filter((t) => t.categoryId && t.occurredAt >= recent14 && t.occurredAt < now && t.amountPaise >= 200000)
    .map((t) => {
      const sample = byCat.get(t.categoryId!) ?? [];
      if (sample.length < 5) return null;
      const s = [...sample].sort((a, b) => a - b);
      const median = s.length % 2 ? s[(s.length - 1) / 2]! : Math.round((s[s.length / 2 - 1]! + s[s.length / 2]!) / 2);
      return t.amountPaise >= median * 3 ? { t, median } : null;
    })
    .filter((x): x is { t: SpendTxn; median: number } => x !== null)
    .sort((a, b) => b.t.amountPaise / b.median - a.t.amountPaise / a.median)
    .slice(0, 2);
  for (const { t, median } of large) {
    const c = cat.get(t.categoryId!)!;
    const where = t.merchantId && merch.get(t.merchantId) ? ` at ${merch.get(t.merchantId)!.name}` : "";
    out.push({
      id: `large_transaction:${t.id}`, rule: "large_transaction", severity: "info",
      title: `Unusually large ${c.name.toLowerCase()} expense`,
      body: `${money(t.amountPaise)}${where} on ${toLocalISODate(t.occurredAt, tz)} — about ${Math.round(t.amountPaise / median)}× your typical ${c.name.toLowerCase()} expense of ${money(median)}.`,
      metrics: [{ label: "Amount", value: money(t.amountPaise) }, { label: "Typical", value: money(median) }],
      href: txnsHref({ category: c.id, from: toLocalISODate(t.occurredAt, tz), to: toLocalISODate(t.occurredAt, tz) }),
    });
  }

  // 7. Weekend vs weekday (last 8 complete weeks) ------------------------------------------------
  const weeks8 = lastCompleteWeeks(ctx, 8);
  const span8: Range = { start: weeks8[0]!.start, end: weeks8.at(-1)!.end };
  if (!input.dataStart || input.dataStart <= span8.start) {
    let weekend = 0, weekday = 0;
    for (const t of txns) {
      if (!inRange(t, span8)) continue;
      const v = t.kind === "expense" ? t.amountPaise : -t.amountPaise;
      const d = localWeekday(t.occurredAt, tz);
      if (d === 0 || d === 6) weekend += v; else weekday += v;
    }
    const weekendDaily = weekend / 16, weekdayDaily = weekday / 40;
    if (weekdayDaily > 0 && weekendDaily >= weekdayDaily * 1.5 && weekendDaily - weekdayDaily >= 30000) {
      out.push({
        id: "weekend_share", rule: "weekend_share", severity: "info",
        title: "Weekends cost more",
        body: `Over the last 8 weeks you spent ${money(Math.round(weekendDaily))} per weekend day vs ${money(Math.round(weekdayDaily))} per weekday (${pct(percentChange(weekdayDaily, weekendDaily)!)} more).`,
        metrics: [{ label: "Weekend day", value: money(Math.round(weekendDaily)) }, { label: "Weekday", value: money(Math.round(weekdayDaily)) }],
      });
    }
  }

  // 8. Late-night food orders ---------------------------------------------------------------------
  const lateCats = new Set([bySlug.get("food-delivery")?.id, bySlug.get("dining-out")?.id].filter(Boolean));
  const late = expenses.filter((t) => t.categoryId && lateCats.has(t.categoryId) && inRange(t, last28) && (localHour(t.occurredAt, tz) >= 22 || localHour(t.occurredAt, tz) < 5));
  if (late.length >= 4) {
    const total = late.reduce((s, t) => s + t.amountPaise, 0);
    out.push({
      id: "late_night", rule: "late_night", severity: "info",
      title: `${late.length} late-night food orders`,
      body: `Between 10 pm and 5 am in the last 28 days: ${money(total)} in total, ${money(averageMinor(total, late.length))} on average.`,
      metrics: [{ label: "Orders", value: String(late.length) }, { label: "Total", value: money(total) }],
      potential: { ...potentialSavings({ monthlyAverage: Math.round((total * 30.4375) / 28), averageOrder: averageMinor(total, late.length) }, { mode: "percent", percent: 50 }), assumption: "half as many late-night orders" },
    });
  }

  // 9. Short rides ---------------------------------------------------------------------------------
  const travel = bySlug.get("travel-transport");
  if (travel && enoughHistory) {
    const rides = expenses.filter((t) => t.categoryId === travel.id && inRange(t, last28) && t.amountPaise <= 25000);
    if (rides.length >= 10) {
      const total = rides.reduce((s, t) => s + t.amountPaise, 0);
      const avg = averageMinor(total, rides.length);
      out.push({
        id: "short_rides", rule: "short_rides", severity: "info",
        title: `${rides.length} short rides in 28 days`,
        body: `Rides under ${money(25000)} averaged ${money(avg)} and added up to ${money(total)}.`,
        metrics: [{ label: "Rides / week", value: (rides.length / weeks28).toFixed(1) }, { label: "Average", value: money(avg) }],
        potential: { ...potentialSavings({ monthlyAverage: Math.round((total * 30.4375) / 28), averageOrder: avg }, { mode: "percent", percent: 25 }), assumption: "a quarter of these rides replaced by walking or transit" },
        href: txnsHref({ category: travel.id, from: last28From, to: today }),
      });
    }
  }

  // 10. Merchant concentration ------------------------------------------------------------------------
  if (enoughHistory) {
    const rows = breakdown(txns, last28, (t) => t.merchantId).filter((r) => r.key);
    const top = rows[0];
    const total = totals(txns, last28).net;
    if (top && total >= 500000 && top.net / total >= 0.35 && top.expenseCount >= 3) {
      const m = merch.get(top.key!);
      if (m) out.push({
        id: `merchant_concentration:${m.id}`, rule: "merchant_concentration", severity: "info",
        title: `${m.name} is ${pct((top.net / total) * 100)} of your spending`,
        body: `${money(top.net)} of ${money(total)} in the last 28 days went to ${m.name} across ${top.expenseCount} purchases.`,
        metrics: [{ label: "Share", value: pct((top.net / total) * 100) }],
        href: txnsHref({ merchant: m.id, from: last28From, to: today }),
      });
    }
  }

  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}
