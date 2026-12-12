import { describe, expect, it } from "vitest";
import { spendingTrend } from "./trend";
import type { SpendTxn } from "./summary";

// Monday 14 Dec 2026, weeks start Monday → complete weeks: 16 Nov, 23 Nov, 30 Nov, 7 Dec.
const c = { timezone: "Asia/Kolkata", now: new Date("2026-12-14T12:00:00Z"), weekStartsOn: 1 as const };
const WEEKS = ["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"];
let seq = 0;
const tx = (day: string, amount: number, kind: SpendTxn["kind"] = "expense"): SpendTxn => ({
  id: String(seq++), occurredAt: new Date(`${day}T06:00:00Z`), amountPaise: amount, kind, status: "completed",
  isExcluded: false, categoryId: null, merchantId: null,
});
const weekly = (amounts: number[]) => amounts.map((a, i) => tx(WEEKS[i]!, a));

describe("spendingTrend", () => {
  it("is worsening when daily averages rise consistently", () => {
    const t = spendingTrend(weekly([70000, 84000, 98000, 112000]), c, null);
    expect(t.status).toBe("worsening");
    expect(t.weeks.map((w) => w.dailyAverage)).toEqual([10000, 12000, 14000, 16000]);
    expect(t.firstToLastPercent).toBeCloseTo(60);
    expect(t.consistentMoves).toBe(3);
  });

  it("is improving when they fall consistently", () => {
    expect(spendingTrend(weekly([140000, 120000, 125000, 90000]), c, null).status).toBe("improving");
  });

  it("is stable for small or inconsistent changes", () => {
    expect(spendingTrend(weekly([100000, 102000, 99000, 101000]), c, null).status).toBe("stable");
    // Alternating 3-then-4 trips a week is noise, not a trend.
    expect(spendingTrend(weekly([210000, 280000, 210000, 280000]), c, null).status).toBe("stable");
    // One big spike: slope positive but only 1 of 3 moves up.
    expect(spendingTrend(weekly([50000, 50000, 200000, 40000]), c, null).status).toBe("stable");
  });

  it("leaves out excluded (fixed-cost) categories", () => {
    const rent = { ...tx("2026-12-08", 2500000), categoryId: "rent" };
    expect(spendingTrend([...weekly([70000, 70000, 70000, 70000]), rent], c, null).weeks[3]!.net).toBe(2570000);
    expect(spendingTrend([...weekly([70000, 70000, 70000, 70000]), rent], c, null, new Set(["rent"])).weeks[3]!.net).toBe(70000);
  });

  it("deducts refunds", () => {
    const t = spendingTrend([...weekly([70000, 70000, 70000, 70000]), tx("2026-12-08", 35000, "refund")], c, null);
    expect(t.weeks[3]!.net).toBe(35000);
  });

  it("uses covered days when data starts mid-week and needs 3 weeks of data", () => {
    // Data starts Thursday 26 Nov: week 1 has no data, week 2 covers 4 days.
    const start = new Date("2026-11-25T18:30:00Z");
    const t = spendingTrend([tx("2026-11-27", 40000), tx("2026-12-01", 70000), tx("2026-12-08", 70000)], c, start);
    expect(t.weeks[0]!.dailyAverage).toBeNull();
    expect(t.weeks[1]).toMatchObject({ days: 4, dailyAverage: 10000 });
    expect(t.status).toBe("stable");
    expect(spendingTrend([tx("2026-12-08", 70000)], c, new Date("2026-12-01T00:00:00Z")).status).toBe("insufficient");
  });
});
