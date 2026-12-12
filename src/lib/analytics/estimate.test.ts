import { describe, expect, it } from "vitest";
import { monthEndEstimate, trailingWindow } from "./estimate";
import type { SpendTxn } from "./summary";

const c = { timezone: "Asia/Kolkata", now: new Date("2026-12-12T12:00:00Z"), weekStartsOn: 1 as const };
const tx = (at: string, amount: number, extra: Partial<SpendTxn> = {}): SpendTxn => ({
  id: at + amount, occurredAt: new Date(at), amountPaise: amount, kind: "expense", status: "completed",
  isExcluded: false, categoryId: null, merchantId: null, ...extra,
});

describe("monthEndEstimate", () => {
  it("uses the 28 complete local days before today", () => {
    const w = trailingWindow(c);
    // 14 Nov 00:00 IST → 12 Dec 00:00 IST
    expect(w.start.toISOString()).toBe("2026-11-13T18:30:00.000Z");
    expect(w.end.toISOString()).toBe("2026-12-11T18:30:00.000Z");
  });

  it("does not multiply a large day-one payment across the month", () => {
    const txns = [
      tx("2026-12-01T04:00:00Z", 2500000), // rent on the 1st
      ...Array.from({ length: 28 }, (_, i) => tx(new Date(Date.UTC(2026, 10, 14 + i, 6)).toISOString(), 50000)),
    ];
    const e = monthEndEstimate(txns, c)!;
    // trailing: 28 × ₹500 + ₹25,000 = ₹39,000 / 28 = ₹1,392.86/day; 19 days left after the 12th
    expect(e.remainingDays).toBe(19);
    expect(e.trailingDailyAverage).toBe(139286);
    expect(e.spentSoFar).toBe(2500000 + 11 * 50000);
    expect(e.monthEnd).toBe(e.spentSoFar + 139286 * 19);
    expect(e.reliable).toBe(true);
    // The naive linear pace would have been far higher.
    expect(e.monthEnd).toBeLessThan(Math.round((e.spentSoFar / 11.73) * 31));
  });

  it("deducts refunds, ignores excluded rows and flags thin history", () => {
    const txns = [
      tx("2026-12-05T06:00:00Z", 100000),
      tx("2026-12-06T06:00:00Z", 40000, { kind: "refund" }),
      tx("2026-12-07T06:00:00Z", 900000, { isExcluded: true }),
    ];
    const e = monthEndEstimate(txns, c)!;
    expect(e.spentSoFar).toBe(60000);
    expect(e.trailingDailyAverage).toBe(Math.round(60000 / 28));
    expect(e.reliable).toBe(false);
  });

  it("never goes below spend so far when refunds dominate the trailing window", () => {
    const e = monthEndEstimate([tx("2026-11-20T06:00:00Z", 500000, { kind: "refund" })], c)!;
    expect(e.trailingDailyAverage).toBe(0);
    expect(e.monthEnd).toBe(0);
  });
});
