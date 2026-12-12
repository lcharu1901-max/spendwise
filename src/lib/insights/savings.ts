/**
 * Potential-savings calculator (pure).
 *
 * POTENTIAL, not actual: "if you cut X, you could save about Y" — computed from your own recent
 * average spend. Nothing here claims money was saved. Actual reductions are measured separately
 * (savings goals, Phase 7) against a recorded baseline.
 */
import { averageMinor, type Paise } from "@/lib/money";
import { monthRange, type PeriodContext, type Range } from "@/lib/time/periods";
import { breakdown, isCounted, inRange, type SpendTxn } from "@/lib/analytics/summary";

export const BASELINE_MONTHS = 3;
const WEEKS_PER_MONTH = 52 / 12;

export interface SavingsBaseline {
  key: string;            // "category:<id>" | "merchant:<id>"
  kind: "category" | "merchant";
  id: string;
  label: string;
  monthlyAverage: Paise;  // average net spend per complete month with data
  ordersPerMonth: number; // average expense count per month
  averageOrder: Paise;
  months: number;         // complete months the baseline is based on
}

export type Reduction = { mode: "percent"; percent: number } | { mode: "orders"; fewerPerWeek: number };

export interface PotentialSavings { monthly: Paise; yearly: Paise }

export function potentialSavings(b: Pick<SavingsBaseline, "monthlyAverage" | "averageOrder">, r: Reduction): PotentialSavings {
  let monthly: number;
  if (r.mode === "percent") {
    const pct = Math.min(100, Math.max(0, r.percent));
    monthly = Math.round((b.monthlyAverage * pct) / 100);
  } else {
    const fewer = Math.max(0, r.fewerPerWeek);
    monthly = Math.round(fewer * WEEKS_PER_MONTH * b.averageOrder);
  }
  monthly = Math.max(0, Math.min(monthly, b.monthlyAverage));
  return { monthly, yearly: monthly * 12 };
}

/** Last `n` complete months that start on or after the month containing `dataStart` (oldest first). */
export function baselineMonths(c: PeriodContext, dataStart: Date | null, n = BASELINE_MONTHS): Range[] {
  const out: Range[] = [];
  for (let i = n; i >= 1; i--) {
    const r = monthRange(c, -i);
    if (dataStart && dataStart.getTime() >= r.end.getTime()) continue;
    if (dataStart && dataStart.getTime() > r.start.getTime()) continue; // partly before data → not comparable
    out.push(r);
  }
  return out;
}

export function buildBaselines(
  txns: readonly SpendTxn[],
  months: readonly Range[],
  categories: readonly { id: string; name: string; isDiscretionary: boolean }[],
  merchants: readonly { id: string; name: string }[],
): SavingsBaseline[] {
  if (!months.length) return [];
  const span: Range = { start: months[0]!.start, end: months.at(-1)!.end };
  const n = months.length;
  const out: SavingsBaseline[] = [];
  const mk = (kind: "category" | "merchant", id: string, label: string, net: number, gross: number, count: number) => {
    if (net <= 0 || count < n) return; // at least ~1 purchase a month to be worth a target
    out.push({
      key: `${kind}:${id}`, kind, id, label,
      monthlyAverage: averageMinor(net, n),
      ordersPerMonth: count / n,
      averageOrder: averageMinor(gross, count),
      months: n,
    });
  };
  const counted = txns.filter((t) => isCounted(t) && inRange(t, span));
  const catById = new Map(categories.map((c) => [c.id, c]));
  for (const row of breakdown(counted, span, (t) => t.categoryId)) {
    const c = row.key ? catById.get(row.key) : undefined;
    if (c?.isDiscretionary) mk("category", c.id, c.name, row.net, row.gross, row.expenseCount);
  }
  const merchById = new Map(merchants.map((m) => [m.id, m]));
  for (const row of breakdown(counted, span, (t) => t.merchantId)) {
    const m = row.key ? merchById.get(row.key) : undefined;
    if (m) mk("merchant", m.id, m.name, row.net, row.gross, row.expenseCount);
  }
  return out.sort((a, b) => b.monthlyAverage - a.monthlyAverage);
}
