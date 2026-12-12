import { describe, expect, it } from "vitest";
import { customRange } from "@/lib/time/periods";
import { platformStats } from "./platforms";
import type { SpendTxn } from "./summary";

const IST = "Asia/Kolkata";
const c = { timezone: IST };
let n = 0;
const t = (at: string, amount: number, merchantId: string | null, p: Partial<SpendTxn> = {}): SpendTxn => ({
  id: String(++n), occurredAt: new Date(at), amountPaise: amount, kind: "expense", status: "completed", isExcluded: false,
  categoryId: null, merchantId, ...p,
});

describe("platformStats", () => {
  const cur = customRange(c, "2026-12-01", "2026-12-14");
  const prev = customRange(c, "2026-11-17", "2026-11-30");
  const txns = [
    t("2026-12-02T05:00:00Z", 40000, "swiggy"), t("2026-12-05T05:00:00Z", 20000, "swiggy"),
    t("2026-12-06T05:00:00Z", 30000, "amazon"), t("2026-12-07T05:00:00Z", 10000, "amazon", { kind: "refund" }),
    t("2026-12-08T05:00:00Z", 5000, null),
    t("2026-11-20T05:00:00Z", 30000, "swiggy"),
  ];
  const s = platformStats(txns, cur, prev, [prev, cur], IST);

  it("ranks platforms by net spend with share, average order and frequency", () => {
    expect(s.rows.map((r) => [r.key, r.net, r.expenseCount, r.averageOrder])).toEqual([
      ["swiggy", 60000, 2, 30000], ["amazon", 20000, 1, 30000], [null, 5000, 1, 5000],
    ]);
    expect(s.rows[0]!.share).toBeCloseTo(60000 / 85000, 5);
    expect(s.rows[0]!.ordersPerWeek).toBe(1);
  });

  it("compares with the previous period and builds the trend", () => {
    const sw = s.rows[0]!;
    expect([sw.previousNet, sw.difference, sw.percent]).toEqual([30000, 30000, 100]);
    expect(sw.trend).toEqual([30000, 60000]);
    expect(s.rows[1]!.percent).toBeNull(); // new this period
  });

  it("concentration counts named platforms only", () => {
    expect(s.platformsUsed).toBe(2);
    expect(s.top3Share).toBeCloseTo(80000 / 85000, 5);
    expect(s.rows[0]!.lastAt).toBe("2026-12-05T05:00:00.000Z");
  });
});

describe("previousWindow", () => {
  const ctx = { timezone: IST, now: new Date("2026-12-12T06:30:00Z") };
  const iso = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: IST, dateStyle: "short" }).format(d);
  it("month-to-date compares with the same days last month", async () => {
    const { previousWindow } = await import("./platforms");
    const p = previousWindow("this_month", customRange(ctx, "2026-12-01", "2026-12-12"), ctx);
    expect([iso(p.start), iso(new Date(p.end.getTime() - 1))]).toEqual(["2026-11-01", "2026-11-12"]);
  });
  it("custom and 3-month ranges compare with the equal-length period before", async () => {
    const { previousWindow } = await import("./platforms");
    const p = previousWindow("custom", customRange(ctx, "2026-12-01", "2026-12-10"), ctx);
    expect([iso(p.start), iso(new Date(p.end.getTime() - 1))]).toEqual(["2026-11-21", "2026-11-30"]);
  });
});
