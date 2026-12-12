/** Synthetic test emails only (no real messages). */
import { describe, expect, it } from "vitest";
import { decide, matchScore, bestMatch, type Candidate, type ExistingTxn } from "./match";
import { decodeMessage, htmlToText, type GmailMessage } from "./mime";
import { candidateQuery, classify, extract, extractDate, primaryReference, UNKNOWN_SENDER_CAP } from "./parse";
import type { DecodedEmail } from "./mime";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const email = (from: string, subject: string, text: string, at = "2026-12-10T08:00:00Z"): DecodedEmail => {
  const domain = /@([^>]+)>?$/.exec(from)![1]!.toLowerCase();
  return { id: "m", from, fromAddress: from, senderDomain: domain, subject, receivedAt: new Date(at), text };
};

const HDFC_UPI = email("HDFC Bank InstaAlerts <alerts@hdfcbank.net>", "❗ You have done a UPI txn. Check details!",
  "Dear Customer, Rs.450.00 has been debited from account 1234 to VPA swiggy.stores@axisbank SWIGGY on 10-12-26. Your UPI transaction reference number is 634512345678. If you did not authorize this transaction, please report.");
const SWIGGY_ORDER = email("Swiggy <noreply@swiggy.in>", "Your Swiggy order was delivered",
  "Order ID: 187654321098 Thank you for ordering. Item total ₹420.00 Delivery fee ₹30.00 Order Total ₹450.00 Paid via UPI");
const ICICI_CARD = email("ICICI Bank <credit_cards@icicibank.com>", "Transaction alert for your ICICI Bank Credit Card",
  "Dear Customer, your ICICI Bank Credit Card XX1234 has been used for a transaction of INR 2,499.00 on Dec 09, 2026 at AMAZON PAY INDIA. Available limit: INR 1,20,000.00.");

describe("mime", () => {
  it("decodes a multipart message preferring HTML, and never reads attachments", () => {
    const msg: GmailMessage = {
      id: "abc", internalDate: String(Date.parse("2026-12-10T08:00:00Z")),
      payload: {
        mimeType: "multipart/mixed",
        headers: [{ name: "From", value: "Swiggy <noreply@swiggy.in>" }, { name: "Subject", value: "Order delivered" }],
        parts: [
          { mimeType: "multipart/alternative", parts: [
            { mimeType: "text/plain", body: { data: b64("View in browser") } },
            { mimeType: "text/html", body: { data: b64("<p>Order Total&nbsp;&#8377;450</p><style>.x{}</style>") } },
          ] },
          { mimeType: "application/pdf", filename: "invoice.pdf", body: { data: b64("SECRET PDF") } },
        ],
      },
    };
    const d = decodeMessage(msg);
    expect(d).toMatchObject({ senderDomain: "swiggy.in", subject: "Order delivered", text: "Order Total ₹450" });
    expect(d.receivedAt.toISOString()).toBe("2026-12-10T08:00:00.000Z");
  });
  it("converts HTML tables to text", () => {
    expect(htmlToText("<tr><td>Total</td><td>Rs 99</td></tr>").replace(/\s+/g, " ").trim()).toBe("Total Rs 99");
  });
});

describe("classification and extraction", () => {
  it("bank UPI debit alert", () => {
    const x = extract(HDFC_UPI);
    expect(x).toMatchObject({ type: "upi_alert", trust: "bank", kind: "expense", amountPaise: 45000, writtenDate: "2026-12-10", paymentHint: "upi" });
    expect(x.references.upiRef).toBe("634512345678");
    expect(x.merchant).toMatchObject({ kind: "platform", slug: "swiggy" });
    expect(x.confidence).toBeGreaterThanOrEqual(0.85);
  });
  it("merchant order confirmation picks the order total, not line items", () => {
    const x = extract(SWIGGY_ORDER);
    expect(x).toMatchObject({ type: "order_confirmation", trust: "merchant", amountPaise: 45000 });
    expect(x.references.orderId).toBe("187654321098");
    expect(x.merchant).toMatchObject({ slug: "swiggy" });
  });
  it("card alert ignores the available-limit amount", () => {
    const x = extract(ICICI_CARD);
    expect(x).toMatchObject({ type: "card_alert", amountPaise: 249900, cardLast4: "1234", writtenDate: "2026-12-09" });
    expect(x.merchant).toMatchObject({ slug: "amazon" });
  });
  it("ignores OTP, failed, statement, promotional and money-in emails", () => {
    expect(classify(email("x <a@hdfcbank.net>", "OTP for transaction", "Your OTP is 123456 for Rs 500"))).toBe("otp");
    expect(classify(email("x <a@hdfcbank.net>", "Transaction declined", "Your payment of Rs 500 was declined"))).toBe("failed");
    expect(classify(email("x <a@icicibank.com>", "Your credit card statement is ready", "Total amount due Rs 9,000"))).toBe("statement");
    expect(classify(email("x <a@zomato.com>", "Flat 50% off tonight!", "Use coupon FEAST. Unsubscribe"))).toBe("promotional");
    expect(classify(email("x <a@hdfcbank.net>", "Amount credited", "Rs 50,000 credited to your account"))).toBe("irrelevant");
  });
  it("refunds are refunds, pending is pending", () => {
    expect(extract(email("Amazon <r@amazon.in>", "Refund processed", "Your refund of ₹1,299.00 has been processed"))).toMatchObject({ type: "refund", kind: "refund", amountPaise: 129900 });
    expect(extract(email("Paytm <n@paytm.com>", "Payment pending", "Your payment of Rs 300 is pending"))).toMatchObject({ type: "pending", status: "pending" });
  });
  it("caps unknown senders below auto-save (anti-spoofing)", () => {
    const fake = extract(email("Bank <alerts@hdfc-secure-alerts.com>", "Rs 9,999 debited", "Rs.9,999.00 has been debited from account 1234 to VPA x@ybl. UPI ref 123456789012"));
    expect(fake.trust).toBe("unknown");
    expect(fake.confidence).toBeLessThanOrEqual(UNKNOWN_SENDER_CAP);
  });
  it("parses dates and builds a bounded query", () => {
    expect(extractDate("on 9 Dec 2026 at")).toBe("2026-12-09");
    expect(extractDate("on 2026-12-01")).toBe("2026-12-01");
    expect(candidateQuery("2026-09-01")).toMatch(/^after:2026\/09\/01 -in:spam -in:trash \(from:hdfcbank\.net/);
    expect(primaryReference({ orderId: "A1", upiRef: "634512345678" })).toBe("634512345678");
  });
});

describe("evidence matching: one purchase, one transaction", () => {
  const debit = extract(HDFC_UPI);
  const order = extract(SWIGGY_ORDER);
  const toCandidate = (x: ReturnType<typeof extract>, at: string): Candidate => ({
    occurredAt: new Date(at), amountPaise: x.amountPaise!, kind: x.kind, merchantKey: x.merchant.kind === "platform" ? x.merchant.slug : null,
    references: x.references, evidenceType: x.evidenceType!,
  });
  const fromDebit: ExistingTxn = { id: "t1", occurredAt: new Date("2026-12-10T08:00:00Z"), amountPaise: 45000, kind: "expense", merchantKey: "swiggy", reference: "634512345678", evidence: ["upi_alert"], source: "gmail" };

  it("an order confirmation merges into the transaction created from the bank alert", () => {
    const s = matchScore(toCandidate(order, "2026-12-10T08:05:00Z"), fromDebit);
    expect(s).toBeGreaterThanOrEqual(0.7);
    const d = decide({ ignored: false, amountPaise: 45000, confidence: order.confidence, reasons: [], status: "completed" }, { txn: fromDebit, score: s }, { autoSave: 0.85, review: 0.4 });
    expect(d).toEqual({ action: "merge", transactionId: "t1", score: s });
  });

  it("a second debit alert of the same amount the same day is NOT merged (two purchases)", () => {
    const other = { ...toCandidate(debit, "2026-12-10T13:00:00Z"), references: { upiRef: "634599999999" } };
    expect(matchScore(other, fromDebit)).toBe(0);
    const noRef = { ...other, references: {} };
    expect(matchScore(noRef, fromDebit)).toBeLessThan(0.7);
  });

  it("matches a statement-imported transaction and never merges different merchants or amounts", () => {
    const csv: ExistingTxn = { ...fromDebit, id: "c1", reference: null, evidence: [], source: "csv", merchantKey: "swiggy" };
    expect(matchScore(toCandidate(debit, "2026-12-10T10:00:00Z"), csv)).toBeGreaterThanOrEqual(0.7);
    expect(matchScore(toCandidate(debit, "2026-12-10T10:00:00Z"), { ...csv, merchantKey: "zomato" })).toBe(0);
    expect(matchScore(toCandidate(debit, "2026-12-10T10:00:00Z"), { ...csv, amountPaise: 45100 })).toBe(0);
    expect(matchScore(toCandidate(debit, "2026-12-14T10:00:00Z"), csv)).toBe(0);
    expect(bestMatch(toCandidate(debit, "2026-12-10T10:00:00Z"), [csv, fromDebit])!.txn.id).toBe("t1");
  });

  it("routes by confidence: auto-save, review, ignore", () => {
    const base = { ignored: false, amountPaise: 1000, reasons: ["x"], status: "completed" as const };
    const t = { autoSave: 0.85, review: 0.4 };
    expect(decide({ ...base, confidence: 0.9 }, null, t)).toEqual({ action: "create", status: "completed" });
    expect(decide({ ...base, confidence: 0.6 }, null, t).action).toBe("review");
    expect(decide({ ...base, confidence: 0.2 }, null, t).action).toBe("ignore");
    expect(decide({ ...base, ignored: true, ignoreReason: "OTP", confidence: 0.9 }, null, t)).toEqual({ action: "ignore", reason: "OTP" });
    const possible = decide({ ...base, confidence: 0.9 }, { txn: fromDebit, score: 0.5 }, t);
    expect(possible).toMatchObject({ action: "review", possibleDuplicateOf: "t1" });
  });
});
