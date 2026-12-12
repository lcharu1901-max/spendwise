import { describe, expect, it } from "vitest";
import { bestDuplicate, duplicateScore, verdict, type DedupeCandidate } from "./dedupe";

const c = (p: Partial<DedupeCandidate>): DedupeCandidate => ({
  occurredAt: new Date("2026-12-10T10:00:00Z"), amountPaise: 45000, kind: "expense", description: "SWIGGY ORDER", ...p,
});

describe("duplicateScore", () => {
  it("same UTR / reference is a certain duplicate", () => {
    expect(duplicateScore(c({ reference: "UTR412345678901" }), c({ reference: "412345678901", description: "UPI debit", occurredAt: new Date("2026-12-11T09:00:00Z") }))).toBe(1);
  });
  it("order email + bank debit for the same merchant within a day is likely", () => {
    const s = duplicateScore(c({ merchantKey: "swiggy" }), c({ merchantKey: "swiggy", description: "UPI/DR/1234567/SWIGGY", occurredAt: new Date("2026-12-10T10:20:00Z") }));
    expect(verdict(s)).toBe("likely");
  });
  it("conflicting references are never auto-merged: they go to review", () => {
    // Could be two real orders, or an order id vs a bank UTR for one order.
    const s = duplicateScore(c({ reference: "ORDER111111", merchantKey: "swiggy" }), c({ reference: "ORDER222222", merchantKey: "swiggy" }));
    expect(verdict(s)).toBe("possible");
  });
  it("different merchants with the same amount are not duplicates", () => {
    expect(verdict(duplicateScore(c({ merchantKey: "swiggy" }), c({ merchantKey: "uber", description: "UBER TRIP" })))).toBe("none");
  });
  it("different amounts, kinds or > 72h apart score zero", () => {
    expect(duplicateScore(c({}), c({ amountPaise: 45001 }))).toBe(0);
    expect(duplicateScore(c({}), c({ kind: "refund" }))).toBe(0);
    expect(duplicateScore(c({}), c({ occurredAt: new Date("2026-12-14T10:00:01Z") }))).toBe(0);
  });
  it("bestDuplicate picks the strongest match", () => {
    const best = bestDuplicate(c({ merchantKey: "swiggy" }), [
      { ...c({ merchantKey: "uber" }), id: "a" },
      { ...c({ merchantKey: "swiggy" }), id: "b" },
    ]);
    expect(best?.match.id).toBe("b");
  });
});
