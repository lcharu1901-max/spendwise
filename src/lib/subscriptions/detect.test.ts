import { describe, expect, it } from "vitest";
import { addInterval, detectSubscriptions, monthlyEquivalent, renewalState, type DetectTxn } from "./detect";

let n = 0;
const tx = (day: string, amount: number, merchantId: string | null, description = "Charge"): DetectTxn => ({
  id: String(n++), occurredAt: new Date(`${day}T06:00:00Z`), amountPaise: amount, kind: "expense", status: "completed",
  isExcluded: false, categoryId: "subs", merchantId, description,
});
const names = new Map([["netflix", "Netflix"], ["swiggy", "Swiggy"], ["gym", "Cult"]]);
const now = new Date("2026-12-12T12:00:00Z");

describe("detectSubscriptions", () => {
  it("finds a monthly series and predicts the next date", () => {
    const d = detectSubscriptions([tx("2026-09-05", 64900, "netflix"), tx("2026-10-05", 64900, "netflix"), tx("2026-11-05", 64900, "netflix"), tx("2026-12-05", 64900, "netflix")], names, now);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ name: "Netflix", interval: "monthly", charges: 4, nextExpectedOn: "2027-01-05", priceChanged: false });
    expect(d[0]!.confidence).toBeGreaterThanOrEqual(0.8);
  });
  it("tolerates a price change and month-length drift, ignores one-off orders at the same merchant", () => {
    const d = detectSubscriptions([
      tx("2026-08-31", 14900, "gym"), tx("2026-09-30", 14900, "gym"), tx("2026-10-31", 15900, "gym"), tx("2026-11-30", 15900, "gym"), tx("2026-11-12", 250000, "gym"),
    ], names, now);
    expect(d[0]).toMatchObject({ interval: "monthly", priceChanged: true, amountPaise: 15900 });
  });
  it("does not flag frequent shopping or irregular charges", () => {
    const swiggy = Array.from({ length: 12 }, (_, i) => tx(`2026-11-${String(1 + i * 2).padStart(2, "0")}`, 40000 + i * 1000, "swiggy"));
    expect(detectSubscriptions(swiggy, names, now)).toEqual([]);
    expect(detectSubscriptions([tx("2026-07-01", 999, null, "ABC"), tx("2026-08-20", 999, null, "ABC"), tx("2026-09-02", 999, null, "ABC")], names, now)).toEqual([]);
  });
  it("needs 3 charges for monthly, drops long-ended series, groups by description when no merchant", () => {
    expect(detectSubscriptions([tx("2026-10-05", 64900, "netflix"), tx("2026-11-05", 64900, "netflix")], names, now)).toEqual([]);
    expect(detectSubscriptions([tx("2026-03-05", 64900, "netflix"), tx("2026-04-05", 64900, "netflix"), tx("2026-05-05", 64900, "netflix")], names, now)).toEqual([]);
    const d = detectSubscriptions([tx("2026-09-09", 11900, null, "SPOTIFY P1234"), tx("2026-10-09", 11900, null, "SPOTIFY P5678"), tx("2026-11-09", 11900, null, "SPOTIFY P9012")], names, now);
    expect(d[0]!.interval).toBe("monthly");
  });
});

describe("helpers", () => {
  it("adds calendar intervals with month-end clamping", () => {
    expect(addInterval("2026-01-31", "monthly")).toBe("2026-02-28");
    expect(addInterval("2026-12-05", "annual")).toBe("2027-12-05");
    expect(addInterval("2026-12-05", "weekly")).toBe("2026-12-12");
  });
  it("computes monthly equivalents and renewal state", () => {
    expect(monthlyEquivalent(120000, "annual")).toBe(10000);
    expect(monthlyEquivalent(10000, "weekly")).toBe(43333);
    expect(renewalState("2026-12-15", "2026-12-12", 30)).toEqual({ state: "upcoming", days: 3 });
    expect(renewalState("2026-12-12", "2026-12-12", 30)).toEqual({ state: "due", days: 0 });
    expect(renewalState("2026-11-20", "2026-12-12", 30)).toEqual({ state: "overdue", days: -22 });
  });
});
