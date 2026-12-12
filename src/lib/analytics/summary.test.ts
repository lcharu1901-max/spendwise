import { describe, expect, it } from "vitest";
import { customRange } from "@/lib/time/periods";
import { breakdown, compareTotals, dailySeries, totals, type SpendTxn } from "./summary";

const IST = "Asia/Kolkata";
const ctx = { timezone: IST, now: new Date("2026-12-12T12:00:00Z") };
const dec = customRange(ctx, "2026-12-01", "2026-12-31");

let n = 0;
function t(p: Partial<SpendTxn> & { at: string; amount: number }): SpendTxn {
  return {
    id: String(++n), occurredAt: new Date(p.at), amountPaise: p.amount, kind: p.kind ?? "expense",
    status: p.status ?? "completed", isExcluded: p.isExcluded ?? false,
    categoryId: p.categoryId ?? null, merchantId: p.merchantId ?? null,
  };
}

const txns = [
  t({ at: "2026-12-02T08:00:00Z", amount: 45000, merchantId: "swiggy", categoryId: "food" }),
  t({ at: "2026-12-03T08:00:00Z", amount: 30000, merchantId: "swiggy", categoryId: "food" }),
  t({ at: "2026-12-04T08:00:00Z", amount: 129900, merchantId: "amazon", categoryId: "shop" }),
  t({ at: "2026-12-05T08:00:00Z", amount: 29900, kind: "refund", merchantId: "amazon", categoryId: "shop" }),
  t({ at: "2026-12-06T08:00:00Z", amount: 99999, status: "failed", merchantId: "amazon" }),
  t({ at: "2026-12-06T09:00:00Z", amount: 55555, status: "pending" }),
  t({ at: "2026-12-07T08:00:00Z", amount: 500000, isExcluded: true }),
  // 31 Dec 23:30 IST is 18:00Z — inside December locally
  t({ at: "2026-12-31T18:00:00Z", amount: 10000, categoryId: "food" }),
  // 1 Jan 00:30 IST is 31 Dec 19:00Z — outside December locally
  t({ at: "2026-12-31T19:00:00Z", amount: 77700 }),
];

describe("totals", () => {
  it("counts only completed, non-excluded rows; refunds reported separately", () => {
    expect(totals(txns, dec)).toEqual({
      gross: 45000 + 30000 + 129900 + 10000,
      refunds: 29900,
      net: 45000 + 30000 + 129900 + 10000 - 29900,
      expenseCount: 4,
      refundCount: 1,
    });
  });
});

describe("breakdown", () => {
  it("groups by merchant, nets refunds, sorts by net, shares sum to 1", () => {
    const rows = breakdown(txns, dec, (x) => x.merchantId);
    expect(rows.map((r) => [r.key, r.net])).toEqual([["amazon", 100000], ["swiggy", 75000], [null, 10000]]);
    expect(rows[1]!.averageExpense).toBe(37500);
    expect(rows.reduce((s, r) => s + (r.share ?? 0), 0)).toBeCloseTo(1);
  });

  it("does not report a share for a group with negative net (refund larger than purchases)", () => {
    const rows = breakdown([t({ at: "2026-12-02T08:00:00Z", amount: 500, kind: "refund", merchantId: "x" }),
      t({ at: "2026-12-02T08:00:00Z", amount: 1000, merchantId: "y" })], dec, (x) => x.merchantId);
    expect(rows.find((r) => r.key === "x")!.share).toBeNull();
  });
});

describe("dailySeries", () => {
  it("includes zero days and buckets by local date", () => {
    const s = dailySeries(txns, dec, IST);
    expect(s).toHaveLength(31);
    expect(s[0]!.date).toBe("2026-12-01");
    expect(s[0]!.net).toBe(0);
    expect(s[30]!.net).toBe(10000);
  });

  it("has one point per day across a DST change", () => {
    const ny = { timezone: "America/New_York", now: new Date("2026-11-30T00:00:00Z") };
    const s = dailySeries([], customRange(ny, "2026-10-30", "2026-11-03"), "America/New_York");
    expect(s.map((p) => p.date)).toEqual(["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03"]);
  });
});

describe("compareTotals", () => {
  const base = { gross: 0, refunds: 0, expenseCount: 0, refundCount: 0 };
  it("computes difference, percent and daily averages", () => {
    const c = compareTotals({ ...base, net: 100000 }, { ...base, net: 128000 }, 10, 10);
    expect(c.difference).toBe(28000);
    expect(c.percent).toBeCloseTo(28);
    expect(c.direction).toBe("increase");
    expect(c.currentDailyAverage).toBe(12800);
  });
  it("returns no percent when the previous period had no spending", () => {
    const c = compareTotals({ ...base, net: 0 }, { ...base, net: 5000 }, 7, 7);
    expect(c.percent).toBeNull();
    expect(c.direction).toBe("increase");
  });
});
