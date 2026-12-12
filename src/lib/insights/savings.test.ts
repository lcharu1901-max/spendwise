import { describe, expect, it } from "vitest";
import { baselineMonths, buildBaselines, potentialSavings } from "./savings";
import type { SpendTxn } from "@/lib/analytics/summary";

const c = { timezone: "Asia/Kolkata", now: new Date("2026-12-12T12:00:00Z") };
let seq = 0;
const tx = (day: string, amount: number, categoryId: string | null, merchantId: string | null, kind: SpendTxn["kind"] = "expense"): SpendTxn => ({
  id: String(seq++), occurredAt: new Date(`${day}T06:00:00Z`), amountPaise: amount, kind, status: "completed",
  isExcluded: false, categoryId, merchantId,
});

describe("potentialSavings", () => {
  it("percent of the monthly average", () => {
    expect(potentialSavings({ monthlyAverage: 600000, averageOrder: 40000 }, { mode: "percent", percent: 25 })).toEqual({ monthly: 150000, yearly: 1800000 });
  });
  it("fewer orders per week × average order, capped at the monthly average", () => {
    expect(potentialSavings({ monthlyAverage: 600000, averageOrder: 40000 }, { mode: "orders", fewerPerWeek: 1 }).monthly).toBe(Math.round((52 / 12) * 40000));
    expect(potentialSavings({ monthlyAverage: 100000, averageOrder: 40000 }, { mode: "orders", fewerPerWeek: 5 }).monthly).toBe(100000);
    expect(potentialSavings({ monthlyAverage: 100000, averageOrder: 40000 }, { mode: "percent", percent: -5 }).monthly).toBe(0);
  });
});

describe("baselines", () => {
  it("uses only complete months fully after the data start", () => {
    expect(baselineMonths(c, null).length).toBe(3);
    expect(baselineMonths(c, new Date("2026-10-10T00:00:00Z")).length).toBe(1); // Oct is partial → only Nov
  });

  it("averages discretionary categories and merchants, refunds deducted", () => {
    const months = baselineMonths(c, null);
    const txns = [
      tx("2026-09-05", 30000, "food", "swiggy"), tx("2026-10-05", 30000, "food", "swiggy"), tx("2026-11-05", 30000, "food", "swiggy"),
      tx("2026-11-06", 30000, "food", "swiggy"), tx("2026-11-07", 30000, "food", "swiggy", "refund"),
      tx("2026-11-08", 900000, "rent", null),
      tx("2026-12-05", 999999, "food", "swiggy"), // current month: excluded
    ];
    const b = buildBaselines(txns, months, [{ id: "food", name: "Food delivery", isDiscretionary: true }, { id: "rent", name: "Rent", isDiscretionary: false }], [{ id: "swiggy", name: "Swiggy" }]);
    expect(b.map((x) => x.key)).toEqual(["category:food", "merchant:swiggy"]);
    expect(b[0]).toMatchObject({ monthlyAverage: 30000, averageOrder: 30000, months: 3 });
    expect(b[0]!.ordersPerMonth).toBeCloseTo(4 / 3);
  });
});
