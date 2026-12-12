/**
 * Platform / merchant statistics. A "platform" is a merchant (Swiggy, Amazon, Uber …): merchant is kept
 * separate from category (what was bought) and payment method (how it was paid).
 */
import { averageMinor, type Paise } from "@/lib/money";
import {
  customRange, localDayCount, monthComparison, monthRange, percentChange, toLocalISODate, weekComparison,
  type PeriodContext, type Range,
} from "@/lib/time/periods";
import { shiftISODate } from "./compare";
import { breakdown, isCounted, inRange, totals, type SpendTxn, type Totals } from "./summary";

export interface PlatformRow extends Totals {
  key: string | null; // merchant id; null = transactions without a merchant
  share: number | null;
  averageOrder: Paise; // gross / expense count
  ordersPerWeek: number;
  previousNet: Paise;
  difference: Paise;
  percent: number | null;
  trend: Paise[]; // net per trend range (e.g. last 6 months)
  lastAt: string | null; // ISO instant of the latest counted expense in the period
}

export interface PlatformSummary {
  rows: PlatformRow[];
  total: Totals;
  platformsUsed: number; // merchants with positive net spend
  topShare: number | null; // share of the largest platform
  /** Share of net spend in the top 3 platforms (concentration). */
  top3Share: number | null;
}

export function platformStats(
  txns: readonly SpendTxn[],
  current: Range,
  previous: Range | null,
  trendRanges: Range[],
  timezone: string,
): PlatformSummary {
  const key = (t: SpendTxn) => t.merchantId;
  const cur = breakdown(txns, current, key);
  const prev = previous ? new Map(breakdown(txns, previous, key).map((r) => [r.key, r.net])) : new Map<string | null, number>();
  const trend = trendRanges.map((r) => new Map(breakdown(txns, r, key).map((b) => [b.key, b.net])));
  const weeks = Math.max(localDayCount(current, timezone) / 7, 1 / 7);
  const last = new Map<string | null, number>();
  for (const t of txns) {
    if (!isCounted(t) || t.kind !== "expense" || !inRange(t, current)) continue;
    const k = key(t);
    if ((last.get(k) ?? 0) < t.occurredAt.getTime()) last.set(k, t.occurredAt.getTime());
  }

  const rows: PlatformRow[] = cur.map((r) => {
    const previousNet = prev.get(r.key) ?? 0;
    return {
      ...r,
      share: r.share,
      averageOrder: averageMinor(r.gross, r.expenseCount),
      ordersPerWeek: Math.round((r.expenseCount / weeks) * 10) / 10,
      previousNet,
      difference: r.net - previousNet,
      percent: previous && previousNet > 0 ? percentChange(previousNet, r.net) : null,
      trend: trend.map((m) => m.get(r.key) ?? 0),
      lastAt: last.has(r.key) ? new Date(last.get(r.key)!).toISOString() : null,
    };
  });
  const total = totals(txns, current);
  const named = rows.filter((r) => r.key !== null && r.net > 0);
  const top3 = named.slice(0, 3).reduce((s, r) => s + r.net, 0);
  return {
    rows,
    total,
    platformsUsed: named.length,
    topShare: named[0]?.share ?? null,
    top3Share: total.net > 0 && named.length ? top3 / total.net : null,
  };
}

/**
 * The window a period is compared against on the Platforms page: the same elapsed slice of the previous
 * week / month for those presets (equivalent windows), otherwise the equal-length period just before.
 */
export function previousWindow(
  period: "this_week" | "this_month" | "last_month" | "last_3_months" | "custom",
  range: Range,
  c: PeriodContext,
): Range {
  if (period === "this_week") return weekComparison(c, 0).previous;
  if (period === "this_month") return monthComparison(c, 0).previous;
  if (period === "last_month") return monthRange(c, -2);
  const days = localDayCount(range, c.timezone);
  const startISO = toLocalISODate(range.start, c.timezone);
  const end = shiftISODate(startISO, -1);
  return customRange(c, shiftISODate(end, -(days - 1)), end);
}
