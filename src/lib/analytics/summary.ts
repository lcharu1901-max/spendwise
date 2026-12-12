/**
 * Pure spend aggregation. Implements the definitions in docs/ARCHITECTURE.md §5:
 *   counted  = status 'completed' AND NOT is_excluded
 *   gross    = Σ counted expense amounts
 *   refunds  = Σ counted refund + reversal amounts (dated when the money came back)
 *   net      = gross − refunds
 * All amounts are integer paise; results stay integers.
 */
import { averageMinor, type Paise } from "@/lib/money";
import { localDayCount, percentChange, toLocalISODate, type Range } from "@/lib/time/periods";

export type TxnKind = "expense" | "refund" | "reversal";
export type TxnStatus = "completed" | "pending" | "failed" | "cancelled";

export interface SpendTxn {
  id: string;
  occurredAt: Date;
  amountPaise: Paise;
  kind: TxnKind;
  status: TxnStatus;
  isExcluded: boolean;
  categoryId: string | null;
  merchantId: string | null;
}

export interface Totals {
  gross: Paise;
  refunds: Paise;
  net: Paise;
  expenseCount: number;
  refundCount: number;
}

export const EMPTY_TOTALS: Totals = Object.freeze({ gross: 0, refunds: 0, net: 0, expenseCount: 0, refundCount: 0 });

export function isCounted(t: Pick<SpendTxn, "status" | "isExcluded">): boolean {
  return t.status === "completed" && !t.isExcluded;
}

export function inRange(t: Pick<SpendTxn, "occurredAt">, r: Range): boolean {
  const ms = t.occurredAt.getTime();
  return ms >= r.start.getTime() && ms < r.end.getTime();
}

function add(acc: Totals, t: SpendTxn): void {
  if (t.kind === "expense") {
    acc.gross += t.amountPaise;
    acc.expenseCount += 1;
  } else {
    acc.refunds += t.amountPaise;
    acc.refundCount += 1;
  }
  acc.net = acc.gross - acc.refunds;
}

export function totals(txns: readonly SpendTxn[], r: Range): Totals {
  const acc = { ...EMPTY_TOTALS };
  for (const t of txns) if (isCounted(t) && inRange(t, r)) add(acc, t);
  return acc;
}

export interface BreakdownRow extends Totals {
  key: string | null; // null = uncategorised / unknown merchant
  /** Share of total net spend (0..1). null when this row or the total is not positive. */
  share: number | null;
  /** Average expense size (gross / expense count). */
  averageExpense: Paise;
}

/** Group counted transactions in `r` by `keyOf`, sorted by net spend (largest first). */
export function breakdown(
  txns: readonly SpendTxn[],
  r: Range,
  keyOf: (t: SpendTxn) => string | null,
): BreakdownRow[] {
  const groups = new Map<string | null, Totals>();
  for (const t of txns) {
    if (!isCounted(t) || !inRange(t, r)) continue;
    const k = keyOf(t);
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { ...EMPTY_TOTALS }));
    add(g, t);
  }
  const totalNet = [...groups.values()].reduce((s, g) => s + g.net, 0);
  return [...groups.entries()]
    .map(([key, g]) => ({
      key,
      ...g,
      share: totalNet > 0 && g.net > 0 ? g.net / totalNet : null,
      averageExpense: averageMinor(g.gross, g.expenseCount),
    }))
    .sort((a, b) => b.net - a.net || b.gross - a.gross);
}

export interface DayPoint extends Totals {
  date: string; // local YYYY-MM-DD
}

/** One point per local calendar day touched by `r` (days with no spending included as zero). */
export function dailySeries(txns: readonly SpendTxn[], r: Range, timezone: string): DayPoint[] {
  const days = localDayCount(r, timezone);
  const points = new Map<string, DayPoint>();
  // Walk from local noon in 24h steps: a 23h/25h DST day can't push noon across a date boundary.
  let cursor = new Date(r.start.getTime() + 12 * 3600 * 1000);
  for (let i = 0; i < days; i++) {
    const date = toLocalISODate(cursor, timezone);
    if (!points.has(date)) points.set(date, { date, ...EMPTY_TOTALS });
    cursor = new Date(cursor.getTime() + 24 * 3600 * 1000);
  }
  // Ensure the final day is present even if 24h stepping skipped it around DST.
  const last = toLocalISODate(new Date(r.end.getTime() - 1), timezone);
  if (days > 0 && !points.has(last)) points.set(last, { date: last, ...EMPTY_TOTALS });

  for (const t of txns) {
    if (!isCounted(t) || !inRange(t, r)) continue;
    const p = points.get(toLocalISODate(t.occurredAt, timezone));
    if (p) add(p, t);
  }
  return [...points.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export interface PeriodComparison {
  previous: Totals;
  current: Totals;
  /** current.net − previous.net (paise). Positive = spent more. */
  difference: Paise;
  /** % change in net spend; null when previous net is not positive. */
  percent: number | null;
  direction: "increase" | "decrease" | "unchanged";
  previousDailyAverage: Paise;
  currentDailyAverage: Paise;
}

export function compareTotals(previous: Totals, current: Totals, previousDays: number, currentDays: number): PeriodComparison {
  const difference = current.net - previous.net;
  return {
    previous,
    current,
    difference,
    percent: previous.net > 0 ? percentChange(previous.net, current.net) : null,
    direction: difference > 0 ? "increase" : difference < 0 ? "decrease" : "unchanged",
    previousDailyAverage: averageMinor(previous.net, previousDays),
    currentDailyAverage: averageMinor(current.net, currentDays),
  };
}
