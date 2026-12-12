import { describe, expect, it } from "vitest";
import type { StatementRow } from "./csv";
import { creditKind, looksLikeTransfer, planRows, summarisePlan, type ExistingTxn, type PlanContext } from "./plan";

const row = (over: Partial<StatementRow>): StatementRow => ({
  index: 0, date: "2026-12-10", time: null, description: "UPI-SWIGGY", amountPaise: 45000, direction: "debit", reference: null, hash: "h", ...over,
});

const ctx = (over: Partial<PlanContext> = {}): PlanContext => ({
  importedHashes: new Set(),
  existing: [],
  toInstant: (d, t) => new Date(`${d}T${t}:00+05:30`),
  merchantFor: (d) => (/swiggy/i.test(d) ? { key: "swiggy", name: "Swiggy" } : { key: null, name: null }),
  ...over,
});

describe("classification helpers", () => {
  it.each([
    "CREDIT CARD PAYMENT HDFC XX1234",
    "BBPS CC BILL PAYMENT",
    "IMPS SELF TRANSFER TO OWN A/C",
    "ACH D- ZERODHA SIP",
    "PAYMENT RECEIVED THANK YOU",
  ])("%s is a transfer", (d) => expect(looksLikeTransfer(d)).toBe(true));

  it.each(["UPI-SWIGGY", "POS AMAZON PAY", "ATM CASH WITHDRAWAL"])("%s is spend", (d) => expect(looksLikeTransfer(d)).toBe(false));

  it("credit kinds", () => {
    expect(creditKind("REFUND AMAZON")).toBe("refund");
    expect(creditKind("UPI REV 412345")).toBe("reversal");
    expect(creditKind("SALARY ACME")).toBeNull();
  });
});

describe("planRows", () => {
  it("new debits are selected; salary credits never are", () => {
    const p = planRows([row({}), row({ description: "SALARY ACME", direction: "credit", amountPaise: 8500000, hash: "s" })], ctx());
    expect(p.map((r) => [r.status, r.selected, r.kind])).toEqual([["new", true, "expense"], ["credit", false, "refund"]]);
    expect(p[0]!.merchantName).toBe("Swiggy");
  });

  it("refund-looking credits are selected as refunds or reversals", () => {
    const p = planRows([row({ description: "UPI REV SWIGGY", direction: "credit" })], ctx());
    expect([p[0]!.status, p[0]!.kind, p[0]!.selected]).toEqual(["refund", "reversal", true]);
  });

  it("card bill payments are flagged, not imported", () => {
    const p = planRows([row({ description: "CREDIT CARD PAYMENT XX1234", amountPaise: 2500000 })], ctx());
    expect([p[0]!.status, p[0]!.selected]).toEqual(["transfer", false]);
  });

  it("already imported hashes are never re-selected", () => {
    const p = planRows([row({ hash: "seen" })], ctx({ importedHashes: new Set(["seen"]) }));
    expect([p[0]!.status, p[0]!.selected]).toEqual(["imported", false]);
  });

  it("a manual entry for the same purchase makes the row a likely duplicate", () => {
    const existing: ExistingTxn[] = [{ id: "m1", occurredAt: new Date("2026-12-10T13:10:00+05:30"), amountPaise: 45000, kind: "expense", description: "Swiggy dinner", merchantKey: "swiggy" }];
    const p = planRows([row({})], ctx({ existing }));
    expect(p[0]!.status).toBe("likely_duplicate");
    expect(p[0]!.selected).toBe(false);
    expect(p[0]!.duplicateOf?.id).toBe("m1");
  });

  it("same amount, different merchant a day later is at most possible", () => {
    const existing: ExistingTxn[] = [{ id: "x", occurredAt: new Date("2026-12-11T12:00:00+05:30"), amountPaise: 45000, kind: "expense", description: "Uber", merchantKey: "uber" }];
    const p = planRows([row({})], ctx({ existing }));
    expect(p[0]!.status).toBe("new");
  });

  it("summary totals only selected rows, expenses and refunds separately", () => {
    const p = planRows([row({}), row({ description: "REFUND SWIGGY", direction: "credit", amountPaise: 10000, hash: "r" }), row({ description: "SALARY", direction: "credit", hash: "s" })], ctx());
    const s = summarisePlan(p);
    expect([s.selectedExpensePaise, s.selectedRefundPaise, s.byStatus.credit]).toEqual([45000, 10000, 1]);
  });
});
