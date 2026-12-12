import { describe, expect, it } from "vitest";
import { monthRange } from "@/lib/time/periods";
import { categoryByMonth, monthlySeries, weekdayPattern, weeklySeries } from "./periodic";
import type { SpendTxn } from "./summary";

const IST = "Asia/Kolkata";
let n = 0;
const t = (at: string, amount: number, p: Partial<SpendTxn> = {}): SpendTxn => ({
  id: String(++n), occurredAt: new Date(at), amountPaise: amount, kind: "expense", status: "completed", isExcluded: false,
  categoryId: null, merchantId: null, ...p,
});

describe("monthlySeries", () => {
  const c = { timezone: IST, now: new Date("2026-03-10T06:30:00Z") };
  const s = monthlySeries([t("2026-01-15T05:00:00Z", 310000), t("2026-02-15T05:00:00Z", 280000), t("2026-03-05T05:00:00Z", 100000)], c, 3);
  it("uses daily averages so different month lengths compare fairly", () => {
    expect(s.map((p) => [p.start, p.days, p.elapsedDays, p.dailyAverage, p.isPartial])).toEqual([
      ["2026-01-01", 31, 31, 10000, false],
      ["2026-02-01", 28, 28, 10000, false],
      ["2026-03-01", 31, 10, 10000, true],
    ]);
    expect(s.map((p) => p.changePercent)).toEqual([null, 0, 0]);
  });
});

describe("weeklySeries", () => {
  it("flags the current week as partial and keeps refunds separate", () => {
    const c = { timezone: IST, now: new Date("2026-12-03T06:30:00Z") };
    const s = weeklySeries([t("2026-11-24T05:00:00Z", 70000), t("2026-12-01T05:00:00Z", 30000), t("2026-12-02T05:00:00Z", 5000, { kind: "refund" })], c, 2);
    expect(s[0]).toMatchObject({ start: "2026-11-23", net: 70000, dailyAverage: 10000, isPartial: false });
    expect(s[1]).toMatchObject({ start: "2026-11-30", gross: 30000, refunds: 5000, net: 25000, elapsedDays: 4, isPartial: true });
  });
});

describe("weekdayPattern", () => {
  it("averages per weekday across complete weeks, ordered from the week start", () => {
    const c = { timezone: IST, now: new Date("2026-12-10T06:30:00Z"), weekStartsOn: 1 as const };
    // Two complete weeks: 23–29 Nov and 30 Nov–6 Dec. Saturdays 28 Nov and 5 Dec.
    const p = weekdayPattern([t("2026-11-28T05:00:00Z", 40000), t("2026-12-05T05:00:00Z", 20000), t("2026-12-09T05:00:00Z", 99999)], c, 2);
    expect(p.points[0]!.label).toBe("Mon");
    expect(p.points.find((x) => x.label === "Sat")!.average).toBe(30000);
    expect(p.points.find((x) => x.label === "Wed")!.total).toBe(0); // current week excluded
  });
});

describe("categoryByMonth", () => {
  it("aligns values per month and folds the tail into 'other'", () => {
    const c = { timezone: IST, now: new Date("2026-03-10T06:30:00Z") };
    const months = [monthRange(c, -1), monthRange(c, 0)];
    const r = categoryByMonth([t("2026-02-02T05:00:00Z", 100, { categoryId: "a" }), t("2026-03-02T05:00:00Z", 300, { categoryId: "a" }), t("2026-03-02T05:00:00Z", 50, { categoryId: "b" })], months, 1);
    expect(r.rows).toEqual([{ key: "a", values: [100, 300], total: 400 }]);
    expect(r.other).toEqual({ key: "__other__", values: [0, 50], total: 50 });
  });
});

describe("trimLeadingEmpty", () => {
  const p = (n: number) => ({ gross: n, refunds: 0, net: n, expenseCount: n ? 1 : 0, refundCount: 0 });
  it("drops periods before the first with data, keeping at least two", async () => {
    const { trimLeadingEmpty } = await import("./periodic");
    expect(trimLeadingEmpty([p(0), p(0), p(5), p(0), p(3)]).map((x) => x.net)).toEqual([5, 0, 3]);
    expect(trimLeadingEmpty([p(0), p(0), p(0), p(4)])).toHaveLength(2);
    expect(trimLeadingEmpty([p(0), p(0), p(0)])).toHaveLength(2);
  });
});
