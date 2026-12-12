import { describe, expect, it } from "vitest";
import { buildInsights, type InsightInput } from "./rules";
import { spendingTrend } from "@/lib/analytics/trend";
import { budgetStatus } from "@/lib/budgets/budgets";
import type { SpendTxn } from "@/lib/analytics/summary";

const ctx = { timezone: "Asia/Kolkata", now: new Date("2026-12-14T12:00:00Z"), weekStartsOn: 1 as const };
let seq = 0;
const tx = (iso: string, amount: number, categoryId: string | null, merchantId: string | null = null, extra: Partial<SpendTxn> = {}): SpendTxn => ({
  id: `t${seq++}`, occurredAt: new Date(iso), amountPaise: amount, kind: "expense", status: "completed",
  isExcluded: false, categoryId, merchantId, ...extra,
});
const categories = [
  { id: "food", name: "Food delivery", slug: "food-delivery", isDiscretionary: true },
  { id: "groc", name: "Groceries", slug: "groceries", isDiscretionary: false },
  { id: "trav", name: "Travel & transport", slug: "travel-transport", isDiscretionary: false },
];
const merchants = [{ id: "swiggy", name: "Swiggy" }, { id: "chai", name: "Chai Point" }, { id: "uber", name: "Uber" }];
const day = (d: string, hhmmIST = "13:00") => new Date(`${d}T${hhmmIST}:00+05:30`).toISOString();

function run(txns: SpendTxn[], extra: Partial<InsightInput> = {}) {
  return buildInsights({
    ctx, currency: "INR", txns, categories, merchants,
    trend: spendingTrend(txns, ctx, null), budgets: [], dataStart: new Date("2026-08-01T00:00:00Z"), ...extra,
  });
}

// A steady baseline: groceries ₹700 every 2 days since August.
const baseline: SpendTxn[] = [];
for (let t = new Date("2026-08-01T07:30:00Z").getTime(); t < ctx.now.getTime(); t += 2 * 86400000) {
  baseline.push(tx(new Date(t).toISOString(), 70000, "groc"));
}

describe("buildInsights", () => {
  it("produces nothing noteworthy for steady spending", () => {
    expect(run(baseline)).toEqual([]);
  });

  it("flags food delivery frequency with a labelled potential saving", () => {
    const orders = Array.from({ length: 12 }, (_, i) => tx(day(`2026-12-${String(1 + i).padStart(2, "0")}`), 45000, "food", "swiggy"));
    const ins = run([...baseline, ...orders]);
    const f = ins.find((i) => i.rule === "food_delivery_frequency")!;
    expect(f.title).toBe("About 3.0 food delivery orders a week");
    expect(f.potential!.assumption).toMatch(/one fewer order a week/);
    expect(f.potential!.monthly).toBe(Math.round((52 / 12) * 45000));
    expect(f.href).toContain("category=food");
  });

  it("flags a category spike vs previous months on a per-day basis", () => {
    const extra = Array.from({ length: 6 }, (_, i) => tx(day(`2026-12-0${2 + i}`), 150000, "groc"));
    const s = run([...baseline, ...extra]).find((i) => i.rule === "category_spike")!;
    expect(s.title).toMatch(/^Groceries is up \d+% this month$/);
  });

  it("flags small repeat purchases, late-night orders, short rides and weekend skew", () => {
    const chai = Array.from({ length: 10 }, (_, i) => tx(day(`2026-11-${20 + i}`), 15000, null, "chai"));
    const late = Array.from({ length: 4 }, (_, i) => tx(day(`2026-12-0${3 + i}`, "23:30"), 50000, "food", "swiggy"));
    const rides = Array.from({ length: 12 }, (_, i) => tx(day(`2026-11-${18 + i}`), 15000, "trav", "uber"));
    const rules = run([...baseline, ...chai, ...late, ...rides]).map((i) => i.rule);
    expect(rules).toEqual(expect.arrayContaining(["small_repeat", "late_night", "short_rides"]));

    // Weekend skew: ₹3,000 every Saturday for 8 weeks.
    const sats = Array.from({ length: 8 }, (_, i) => tx(new Date(Date.UTC(2026, 9, 17 + i * 7, 7)).toISOString(), 300000, null));
    expect(run([...baseline, ...sats]).some((i) => i.rule === "weekend_share")).toBe(true);
  });

  it("flags an unusually large expense against the category median", () => {
    const big = tx(day("2026-12-10"), 500000, "groc");
    const l = run([...baseline, big]).find((i) => i.rule === "large_transaction")!;
    expect(l.body).toContain("7×");
  });

  it("reports budget pace and overspend, with warnings first", () => {
    const ins = run(baseline, {
      budgets: [
        { categoryId: null, name: "Monthly", status: budgetStatus(1000000, 700000, [70, 85, 100], 31, 14) },
        { categoryId: "food", name: "Food delivery", status: budgetStatus(100000, 120000, [70, 85, 100], 31, 14) },
      ],
    });
    expect(ins[0]!.rule).toBe("budget_over");
    expect(ins.find((i) => i.rule === "budget_pace")!.body).toMatch(/remaining 18 days/);
  });

  it("ignores excluded and pending rows and needs history for frequency rules", () => {
    const orders = Array.from({ length: 12 }, (_, i) => tx(day(`2026-12-${String(1 + i).padStart(2, "0")}`), 45000, "food", "swiggy", { isExcluded: true }));
    expect(run([...baseline, ...orders]).some((i) => i.rule === "food_delivery_frequency")).toBe(false);
    const real = Array.from({ length: 12 }, (_, i) => tx(day(`2026-12-${String(1 + i).padStart(2, "0")}`), 45000, "food", "swiggy"));
    expect(run(real, { dataStart: new Date("2026-12-01T00:00:00Z") }).some((i) => i.rule === "food_delivery_frequency")).toBe(false);
  });
});
