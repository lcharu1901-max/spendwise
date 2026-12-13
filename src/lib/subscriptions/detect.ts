/**
 * Recurring-charge detection and subscription maths (pure).
 *
 * A series is a group of counted expenses at one merchant (or with one cleaned description when there
 * is no merchant) whose gaps fit a billing interval and whose amounts are stable. Detection only
 * SUGGESTS; the user confirms. We never claim a subscription is "unused": SpendWise has no usage data.
 * The most we say is that no charge has been seen since a date (it may have been cancelled or moved).
 */
import { cleanDescription } from "@/lib/merchants/normalize";
import type { Paise } from "@/lib/money";
import { isCounted, type SpendTxn } from "@/lib/analytics/summary";

export type BillingInterval = "weekly" | "monthly" | "quarterly" | "semiannual" | "annual" | "custom";

const BANDS: { interval: Exclude<BillingInterval, "custom">; days: number; min: number; max: number; tolerance: number }[] = [
  { interval: "weekly", days: 7, min: 6, max: 8, tolerance: 1 },
  { interval: "monthly", days: 30, min: 26, max: 34, tolerance: 3 },
  { interval: "quarterly", days: 91, min: 84, max: 98, tolerance: 6 },
  { interval: "semiannual", days: 182, min: 172, max: 192, tolerance: 8 },
  { interval: "annual", days: 365, min: 352, max: 378, tolerance: 10 },
];

export interface DetectTxn extends SpendTxn { description: string }

export interface DetectedSubscription {
  key: string; // merchant:<id> | desc:<cleaned>
  name: string;
  merchantId: string | null;
  categoryId: string | null;
  amountPaise: Paise;      // latest charge
  interval: Exclude<BillingInterval, "custom">;
  intervalDays: number;
  charges: number;
  firstChargedOn: string;  // YYYY-MM-DD (UTC date of instant; display only)
  lastChargedOn: string;
  nextExpectedOn: string;
  confidence: number;
  priceChanged: boolean;
}

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

export function addInterval(isoDate: string, interval: BillingInterval, intervalDays?: number | null): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const months = { monthly: 1, quarterly: 3, semiannual: 6, annual: 12 } as Record<string, number>;
  if (months[interval]) {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + months[interval]!);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last)); // 31 Jan → 28/29 Feb
  } else d.setUTCDate(d.getUTCDate() + (interval === "weekly" ? 7 : intervalDays ?? 30));
  return iso(d);
}

/** Monthly equivalent of a recurring amount (for totals). */
export function monthlyEquivalent(amount: Paise, interval: BillingInterval, intervalDays?: number | null): Paise {
  const perYear = { weekly: 52, monthly: 12, quarterly: 4, semiannual: 2, annual: 1 } as Record<string, number>;
  const n = perYear[interval] ?? 365 / Math.max(1, intervalDays ?? 30);
  return Math.round((amount * n) / 12);
}

export function detectSubscriptions(txns: readonly DetectTxn[], merchantNames: ReadonlyMap<string, string>, now: Date): DetectedSubscription[] {
  const groups = new Map<string, DetectTxn[]>();
  for (const t of txns) {
    if (t.kind !== "expense" || !isCounted(t)) continue;
    const key = t.merchantId ? `merchant:${t.merchantId}` : `desc:${cleanDescription(t.description).toLowerCase().replace(/\d+/g, "").trim()}`;
    if (key === "desc:") continue;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(t);
  }
  const out: DetectedSubscription[] = [];
  for (const [key, list] of groups) {
    const s = [...list].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
    // Keep the dominant amount cluster (±15% of the latest), so a one-off order at the same merchant
    // doesn't break a Netflix series; allow at most one price change inside the cluster.
    const latest = s.at(-1)!.amountPaise;
    const series = s.filter((t) => Math.abs(t.amountPaise - latest) / latest <= 0.15 || Math.abs(t.amountPaise - median(s.map((x) => x.amountPaise))) / latest <= 0.05);
    if (series.length < 2) continue;
    const gaps = series.slice(1).map((t, i) => (t.occurredAt.getTime() - series[i]!.occurredAt.getTime()) / DAY);
    const g = median(gaps);
    const band = BANDS.find((b) => g >= b.min && g <= b.max);
    if (!band) continue;
    const regular = gaps.filter((x) => Math.abs(x - band.days) <= band.tolerance + (band.interval === "monthly" ? 2 : 0)).length;
    const minCharges = band.interval === "annual" || band.interval === "semiannual" ? 2 : 3;
    if (series.length < minCharges || regular < Math.ceil(gaps.length * 0.75)) continue;
    // Too many purchases between charges → it's a shop you visit, not a subscription.
    if (s.length > series.length * 1.5 + 1) continue;
    const amounts = new Set(series.map((t) => t.amountPaise));
    const last = series.at(-1)!;
    let confidence = 0.5 + Math.min(0.3, (series.length - minCharges) * 0.1) + (regular === gaps.length ? 0.1 : 0) + (amounts.size === 1 ? 0.1 : 0);
    confidence = Number(Math.min(0.99, confidence).toFixed(2));
    const lastOn = iso(last.occurredAt);
    out.push({
      key,
      name: last.merchantId ? merchantNames.get(last.merchantId) ?? cleanDescription(last.description) : cleanDescription(last.description).slice(0, 80),
      merchantId: last.merchantId, categoryId: last.categoryId, amountPaise: last.amountPaise,
      interval: band.interval, intervalDays: band.days, charges: series.length,
      firstChargedOn: iso(series[0]!.occurredAt), lastChargedOn: lastOn, nextExpectedOn: addInterval(lastOn, band.interval),
      confidence, priceChanged: amounts.size > 1,
    });
  }
  // Ignore series whose last charge is very stale (more than 2 intervals ago): likely ended.
  return out.filter((d) => (now.getTime() - Date.parse(d.lastChargedOn)) / DAY <= d.intervalDays * 2 + 7).sort((a, b) => b.confidence - a.confidence || b.amountPaise - a.amountPaise);
}

export type RenewalState = "upcoming" | "due" | "overdue" | "later";

/** Where a subscription stands relative to today (YYYY-MM-DD, user's local date). */
export function renewalState(nextExpectedOn: string | null, today: string, intervalDays: number): { state: RenewalState; days: number | null } {
  if (!nextExpectedOn) return { state: "later", days: null };
  const days = Math.round((Date.parse(nextExpectedOn) - Date.parse(today)) / DAY);
  const grace = Math.max(3, Math.round(intervalDays * 0.1));
  if (days < -grace) return { state: "overdue", days };
  if (days <= 0) return { state: "due", days };
  if (days <= 7) return { state: "upcoming", days };
  return { state: "later", days };
}
