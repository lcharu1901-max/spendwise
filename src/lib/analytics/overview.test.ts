import { describe, expect, it } from "vitest";
import { presetRange } from "@/lib/time/periods";
import { buildOverview, type OverviewTxn } from "./overview";

const ctx = { timezone: "Asia/Kolkata", now: new Date("2026-12-12T12:00:00Z") };
const tx = (id: string, at: string, amount: number, extra: Partial<OverviewTxn> = {}): OverviewTxn => ({
  id, occurredAt: new Date(at), amountPaise: amount, kind: "expense", status: "completed", isExcluded: false,
  categoryId: "food", merchantId: "swiggy", description: "Swiggy", paymentMethodId: null, ...extra,
});

const base = {
  ctx, currency: "INR" as const,
  categories: [{ id: "food", name: "Food delivery", icon: "bike", color: null }],
  merchants: [{ id: "swiggy", name: "Swiggy" }],
  paymentMethods: [],
  filter: { range: presetRange("this_month", ctx), label: "This month" },
};

describe("buildOverview", () => {
  const data = buildOverview({
    ...base,
    monthlyBudgetPaise: 1000000,
    txns: [
      tx("a", "2026-12-02T05:00:00Z", 450000),
      tx("b", "2026-11-05T05:00:00Z", 300000), // within same elapsed slice of Nov (1–12)
      tx("c", "2026-11-20T05:00:00Z", 999900), // later in Nov: excluded from MoM slice, included in last month total
    ],
  });

  it("compares month-to-date with the same elapsed slice of last month", () => {
    expect(data.thisMonth.current.net).toBe(450000);
    expect(data.thisMonth.previous.net).toBe(300000);
    expect(data.thisMonth.comparison.percent).toBeCloseTo(50);
    expect(data.thisMonth.isPartial).toBe(true);
    expect(data.thisMonth.progressLabel).toBe("12 of 31 days");
    expect(data.lastMonth.net).toBe(1299900);
  });

  it("computes budget utilisation and threshold level", () => {
    // ₹5,500 left over 20 days (12th–31st inclusive) = ₹275/day
    expect(data.budget).toMatchObject({ spent: 450000, utilisation: 0.45, level: "ok", daysRemaining: 20, dailyAllowance: 27500 });
  });

  it("builds six months, oldest first, with the current month flagged partial", () => {
    expect(data.sixMonthTrend.map((m) => m.month)).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(data.sixMonthTrend.at(-1)!.partial).toBe(true);
    expect(data.sixMonthTrend.at(-2)!.net).toBe(1299900);
  });

  it("estimates month end from the trailing 28-day average and needs history to be reliable", () => {
    // ₹4,500 so far; trailing 28 days hold ₹4,500 + ₹9,999 → ₹517.82/day × 19 remaining days
    expect(data.projection).toEqual({ monthEnd: 450000 + Math.round(1449900 / 28) * 19, reliable: false });
    const busy = buildOverview({
      ...base, monthlyBudgetPaise: null,
      txns: Array.from({ length: 6 }, (_, i) => tx(`t${i}`, `2026-12-0${i + 1}T05:00:00Z`, 10000)),
    });
    expect(busy.projection?.reliable).toBe(true);
    const early = buildOverview({ ...base, ctx: { ...ctx, now: new Date("2026-12-03T12:00:00Z") }, monthlyBudgetPaise: null, txns: [] });
    expect(early.projection?.reliable).toBe(false);
    expect(early.budget).toBeNull();
  });

  it("names breakdown rows and handles empty data", () => {
    expect(data.categories[0]).toMatchObject({ name: "Food delivery", net: 450000, share: 1 });
    expect(data.topPlatforms[0]!.name).toBe("Swiggy");
    const empty = buildOverview({ ...base, monthlyBudgetPaise: null, txns: [] });
    expect(empty.hasAnyData).toBe(false);
    expect(empty.thisMonth.comparison.percent).toBeNull();
    expect(empty.categories).toEqual([]);
  });
});
