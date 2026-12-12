import { describe, expect, it } from "vitest";
import { budgetStatus, effectiveBudgets, monthParam, suggestBudget, type BudgetRow } from "./budgets";

const row = (month: string, amount: number, extra: Partial<BudgetRow> = {}): BudgetRow => ({
  id: `${month}-${extra.categoryId ?? "all"}-${amount}`, month, categoryId: null, amountPaise: amount,
  isRecurring: true, active: true, thresholds: [70, 85, 100], ...extra,
});

describe("effectiveBudgets", () => {
  it("carries recurring rows forward and ignores one-off rows in other months", () => {
    const rows = [row("2026-09-01", 1000), row("2026-11-01", 500, { isRecurring: false }), row("2026-10-01", 300, { categoryId: "food" })];
    const eff = effectiveBudgets(rows, "2026-12-01");
    expect(eff.map((b) => [b.categoryId, b.amountPaise, b.inherited])).toEqual([[null, 1000, true], ["food", 300, true]]);
    expect(effectiveBudgets(rows, "2026-11-01").find((b) => b.categoryId === null)!.amountPaise).toBe(500);
    expect(effectiveBudgets(rows, "2026-08-01")).toEqual([]);
  });

  it("stops at an inactive marker", () => {
    const rows = [row("2026-09-01", 1000), row("2026-12-01", 0, { active: false })];
    expect(effectiveBudgets(rows, "2026-12-01")).toEqual([]);
    expect(effectiveBudgets(rows, "2027-01-01")).toEqual([]);
    expect(effectiveBudgets(rows, "2026-11-01")).toHaveLength(1);
  });
});

describe("budgetStatus", () => {
  it("computes levels, crossed threshold, pace and daily allowance mid-month", () => {
    const s = budgetStatus(1000000, 870000, [70, 85, 100], 31, 12);
    expect(s).toMatchObject({ level: "85", crossed: 85, remaining: 130000, over: 0, daysRemaining: 20, dailyAllowance: 6500 });
    expect(s.expectedByNow).toBe(Math.round((1000000 * 12) / 31));
  });

  it("reports overspend and no allowance for a complete month", () => {
    const s = budgetStatus(100000, 125000, [70, 85, 100], 30, 30);
    expect(s).toMatchObject({ level: "100", crossed: 100, remaining: 0, over: 25000, dailyAllowance: null, expectedByNow: null });
  });

  it("honours custom thresholds and exact boundaries", () => {
    expect(budgetStatus(1000, 500, [50], 30, 30).crossed).toBe(50);
    expect(budgetStatus(1000, 499, [50], 30, 30).crossed).toBeNull();
    expect(budgetStatus(1000, 700, [], 30, 30)).toMatchObject({ crossed: null, level: "70" });
  });
});

describe("helpers", () => {
  it("suggests the recent average rounded up to ₹100", () => {
    expect(suggestBudget([1234500, 1100000, 0])).toBe(1170000);
    expect(suggestBudget([])).toBeNull();
  });
  it("validates month params", () => {
    expect(monthParam("2026-12")).toBe("2026-12-01");
    expect(monthParam("2026-13")).toBeNull();
    expect(monthParam("x")).toBeNull();
  });
});
