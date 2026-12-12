/**
 * ⚠️ DEVELOPMENT / PREVIEW SAMPLE DATA — NOT REAL TRANSACTIONS.
 * Deterministic fixtures for the /preview route and UI checks. Never imported by
 * production data paths (src/server/**). Generated relative to `now` so the
 * dashboard always has a realistic current month.
 */
import type { CategoryRef, MerchantRef, OverviewTxn, PaymentMethodRef } from "@/lib/analytics/overview";

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const PREVIEW_CATEGORIES: CategoryRef[] = [
  { id: "c-food", name: "Food delivery", icon: "bike", color: null },
  { id: "c-dining", name: "Dining out", icon: "utensils", color: null },
  { id: "c-groceries", name: "Groceries", icon: "shopping-basket", color: null },
  { id: "c-shopping", name: "Shopping", icon: "shopping-bag", color: null },
  { id: "c-travel", name: "Travel & transport", icon: "car", color: null },
  { id: "c-fuel", name: "Fuel", icon: "fuel", color: null },
  { id: "c-ent", name: "Entertainment", icon: "clapperboard", color: null },
  { id: "c-subs", name: "Subscriptions", icon: "repeat", color: null },
  { id: "c-bills", name: "Bills & utilities", icon: "receipt", color: null },
  { id: "c-health", name: "Health", icon: "heart-pulse", color: null },
];

export const PREVIEW_PAYMENT_METHODS: PaymentMethodRef[] = [
  { id: "p-gpay", name: "Google Pay" },
  { id: "p-hdfc", name: "HDFC Credit Card" },
  { id: "p-cash", name: "Cash" },
];

interface Spec { merchant: string; category: string; desc: string; perMonth: number; min: number; max: number; pm: string }
const SPECS: Spec[] = [
  { merchant: "Swiggy", category: "c-food", desc: "SWIGGY*ORDER", perMonth: 9, min: 220, max: 780, pm: "p-gpay" },
  { merchant: "Zomato", category: "c-food", desc: "ZOMATO ONLINE ORDER", perMonth: 6, min: 250, max: 900, pm: "p-gpay" },
  { merchant: "Blinkit", category: "c-groceries", desc: "BLINKIT COMMERCE", perMonth: 5, min: 300, max: 1400, pm: "p-gpay" },
  { merchant: "BigBasket", category: "c-groceries", desc: "BIGBASKET", perMonth: 2, min: 1200, max: 3200, pm: "p-hdfc" },
  { merchant: "Amazon", category: "c-shopping", desc: "AMAZON PAY INDIA", perMonth: 3, min: 400, max: 4200, pm: "p-hdfc" },
  { merchant: "Flipkart", category: "c-shopping", desc: "FLIPKART INTERNET", perMonth: 1.2, min: 600, max: 3800, pm: "p-hdfc" },
  { merchant: "Myntra", category: "c-shopping", desc: "MYNTRA DESIGNS", perMonth: 0.8, min: 900, max: 3500, pm: "p-hdfc" },
  { merchant: "Uber", category: "c-travel", desc: "UBER INDIA", perMonth: 7, min: 140, max: 620, pm: "p-gpay" },
  { merchant: "Ola", category: "c-travel", desc: "OLA CABS", perMonth: 2, min: 120, max: 450, pm: "p-gpay" },
  { merchant: "Indian Oil", category: "c-fuel", desc: "IOCL FUEL STATION", perMonth: 2, min: 1500, max: 2600, pm: "p-hdfc" },
  { merchant: "BookMyShow", category: "c-ent", desc: "BOOKMYSHOW", perMonth: 0.7, min: 450, max: 1100, pm: "p-hdfc" },
  { merchant: "Third Wave Coffee", category: "c-dining", desc: "THIRD WAVE COFFEE", perMonth: 4, min: 250, max: 520, pm: "p-gpay" },
  { merchant: "Apollo Pharmacy", category: "c-health", desc: "APOLLO PHARMACY", perMonth: 1, min: 300, max: 1500, pm: "p-gpay" },
];
const MONTHLY: Spec[] = [
  { merchant: "Netflix", category: "c-subs", desc: "NETFLIX.COM", perMonth: 1, min: 649, max: 649, pm: "p-hdfc" },
  { merchant: "Spotify", category: "c-subs", desc: "SPOTIFY INDIA", perMonth: 1, min: 119, max: 119, pm: "p-hdfc" },
  { merchant: "Airtel", category: "c-bills", desc: "AIRTEL POSTPAID", perMonth: 1, min: 599, max: 599, pm: "p-gpay" },
];

export function buildPreviewData(now: Date) {
  const rand = mulberry32(20261212);
  const merchants: MerchantRef[] = [...SPECS, ...MONTHLY].map((s) => ({ id: `m-${s.merchant.toLowerCase().replace(/\W+/g, "-")}`, name: s.merchant }));
  const mid = (name: string) => merchants.find((m) => m.name === name)!.id;
  const txns: OverviewTxn[] = [];
  let n = 0;
  const DAY = 86_400_000;
  const days = 200;
  const start = now.getTime() - days * DAY;
  const push = (s: Spec, at: number, rupees: number, extra: Partial<OverviewTxn> = {}) =>
    txns.push({
      id: `preview-${++n}`, occurredAt: new Date(at), description: s.desc, amountPaise: Math.round(rupees) * 100,
      kind: "expense", status: "completed", isExcluded: false, categoryId: s.category, merchantId: mid(s.merchant),
      paymentMethodId: s.pm, ...extra,
    });

  for (let d = 0; d <= days; d++) {
    const dayStart = start + d * DAY;
    // Spending drifts upward slightly over time, so the trend isn't flat.
    const drift = 0.85 + (d / days) * 0.3;
    for (const s of SPECS) {
      if (rand() < (s.perMonth / 30) * drift) {
        const at = dayStart + (9 + rand() * 13) * 3_600_000;
        const amount = s.min + rand() * (s.max - s.min);
        if (at < now.getTime()) push(s, at, amount);
      }
    }
    const date = new Date(dayStart);
    for (const [i, s] of MONTHLY.entries()) {
      if (date.getUTCDate() === 5 + i * 6) push(s, dayStart + 6 * 3_600_000, s.min);
    }
  }
  // A refund, a pending payment and a failed payment in the recent past.
  const amazon = SPECS.find((s) => s.merchant === "Amazon")!;
  push(amazon, now.getTime() - 2 * DAY, 1299, { kind: "refund", description: "AMAZON REFUND" });
  push(SPECS[0]!, now.getTime() - 3 * 3_600_000, 412, { status: "pending" });
  push(SPECS[7]!, now.getTime() - 26 * 3_600_000, 260, { status: "failed" });

  return {
    txns: txns.filter((t) => t.occurredAt.getTime() <= now.getTime()),
    categories: PREVIEW_CATEGORIES,
    merchants,
    paymentMethods: PREVIEW_PAYMENT_METHODS,
    monthlyBudgetPaise: 45_000_00,
  };
}
