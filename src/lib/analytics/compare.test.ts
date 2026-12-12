import { describe, expect, it } from "vitest";
import { buildComparison, compareSpec, shiftISODate } from "./compare";
import type { SpendTxn } from "./summary";

const IST = "Asia/Kolkata";
let n = 0;
const t = (at: string, amount: number, p: Partial<SpendTxn> = {}): SpendTxn => ({
  id: String(++n), occurredAt: new Date(at), amountPaise: amount, kind: "expense", status: "completed", isExcluded: false,
  categoryId: null, merchantId: null, ...p,
});

describe("compareSpec", () => {
  it("month-to-date uses equal elapsed windows and compares totals", () => {
    const s = compareSpec("month", { timezone: IST, now: new Date("2026-12-12T06:30:00Z") }); // 12 Dec, noon IST
    expect([s.isPartial, s.basis, s.currentDays, s.previousDays]).toEqual([true, "total", 12, 12]);
  });

  it("complete months of different length compare daily averages", () => {
    const s = compareSpec("last_month", { timezone: IST, now: new Date("2026-03-10T06:30:00Z") }); // Feb (28) vs Jan (31)
    expect([s.isPartial, s.basis, s.currentDays, s.previousDays]).toEqual([false, "daily_average", 28, 31]);
  });

  it("30 March vs February is clamped and switches to daily averages", () => {
    const s = compareSpec("month", { timezone: IST, now: new Date("2026-03-30T06:30:00Z") });
    expect(s.clamped).toBe(true);
    expect(s.basis).toBe("daily_average");
  });

  it("custom range defaults the comparison to the equal-length period just before", () => {
    const s = compareSpec("custom", { timezone: IST, now: new Date("2026-12-12T06:30:00Z") }, { aFrom: "2026-11-11", aTo: "2026-11-20" });
    expect(s.basis).toBe("total");
    expect(s.previousDays).toBe(10);
    expect(new Date(s.previous.end.getTime() - 1).toISOString()).toBe("2026-11-10T18:29:59.999Z"); // 10 Nov 23:59:59 IST
  });

  it("rejects ranges over a year or in the future", () => {
    const c = { timezone: IST, now: new Date("2026-12-12T06:30:00Z") };
    expect(() => compareSpec("custom", c, { aFrom: "2024-01-01", aTo: "2025-06-01" })).toThrow(/one year/);
    expect(() => compareSpec("custom", c, { aFrom: "2027-01-01", aTo: "2027-01-05" })).toThrow(/future/);
  });

  it("shiftISODate crosses months and years", () => {
    expect(shiftISODate("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftISODate("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("buildComparison", () => {
  const c = { timezone: IST, now: new Date("2026-12-03T12:30:00Z") }; // Thu 3 Dec 18:00 IST, week starts Mon 30 Nov
  const spec = compareSpec("week", c);
  const txns = [
    // this week (Mon 30 Nov → now)
    t("2026-11-30T05:00:00Z", 50000, { categoryId: "food", merchantId: "swiggy" }),
    t("2026-12-02T05:00:00Z", 30000, { categoryId: "shop", merchantId: "amazon" }),
    t("2026-12-02T06:00:00Z", 10000, { kind: "refund", categoryId: "shop", merchantId: "amazon" }),
    // last week, same elapsed slice (Mon 23 → Thu 26 18:00)
    t("2026-11-23T05:00:00Z", 20000, { categoryId: "food", merchantId: "swiggy" }),
    t("2026-11-26T05:00:00Z", 40000, { categoryId: "fuel", merchantId: "hp" }),
    // last week AFTER the equivalent point: must not count
    t("2026-11-27T05:00:00Z", 99900, { categoryId: "food" }),
    // not counted
    t("2026-12-01T05:00:00Z", 77700, { status: "pending" }),
  ];
  const r = buildComparison(txns, spec, IST);

  it("compares net spend over equivalent elapsed windows", () => {
    expect([r.current.net, r.previous.net]).toEqual([70000, 60000]);
    expect(r.difference).toBe(10000);
    expect(r.percent).toBeCloseTo(16.667, 2);
    expect(r.direction).toBe("increase");
    expect(r.spec.isPartial).toBe(true);
  });

  it("reports refunds separately", () => {
    expect([r.current.refunds, r.previous.refunds, r.refundsDifference]).toEqual([10000, 0, 10000]);
  });

  it("ranks movers by absolute change and labels new / stopped", () => {
    expect(r.categories.map((m) => [m.key, m.difference, m.status])).toEqual([
      ["fuel", -40000, "stopped"],
      ["food", 30000, "up"],
      ["shop", 20000, "new"],
    ]);
    expect(r.categories.find((m) => m.key === "shop")!.percent).toBeNull();
  });

  it("cumulative lines align on day 1 and the current line stops at today", () => {
    expect(r.cumulative).toHaveLength(7);
    expect(r.cumulative.map((p) => p.current)).toEqual([50000, 50000, 70000, 70000, null, null, null]);
    expect(r.cumulative[3]!.previous).toBe(60000);
    expect(r.cumulative[4]!.previous).toBe(159900); // previous full week continues for context
  });

  it("no previous spending -> no percentage", () => {
    const only = buildComparison([t("2026-12-01T05:00:00Z", 1000)], spec, IST);
    expect([only.percent, only.previousHasData]).toEqual([null, false]);
  });

  it("daily-average basis normalises movers by days", () => {
    const s = compareSpec("last_month", { timezone: IST, now: new Date("2026-03-10T06:30:00Z") });
    const rr = buildComparison([t("2026-02-10T05:00:00Z", 280000, { categoryId: "x" }), t("2026-01-10T05:00:00Z", 310000, { categoryId: "x" })], s, IST);
    expect([rr.currentValue, rr.previousValue, rr.difference]).toEqual([10000, 10000, 0]);
    expect(rr.categories[0]!.status).toBe("flat");
  });
});
