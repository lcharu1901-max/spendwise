/**
 * Classify a transactional email and extract the purchase fields (pure, deterministic).
 *
 * Output is the ONLY thing kept from an email: type, amount, date, merchant text, reference(s),
 * card/VPA hints and a confidence score with reasons. The text itself is discarded by the caller.
 *
 * Confidence reflects how sure we are that this is a real, completed expense with the right amount:
 * it starts from the email type and sender trust and is adjusted by what could be extracted.
 * Unknown senders are capped below the auto-save range, so a spoofed "debit alert" can at most
 * reach the review queue.
 */
import { resolveMerchant, type MerchantResolution } from "@/lib/merchants/normalize";
import { parseToMinor, type Paise } from "@/lib/money";
import type { DecodedEmail } from "./mime";

export type EmailType =
  | "bank_debit" | "card_alert" | "upi_alert" | "order_confirmation" | "payment_confirmation" | "receipt"
  | "refund" | "failed" | "pending" | "otp" | "statement" | "promotional" | "irrelevant";

export type EvidenceType =
  | "order_confirmation" | "payment_confirmation" | "bank_debit" | "card_alert" | "upi_alert" | "receipt" | "refund_notice" | "other";

/** Sender domains we trust to send genuine transaction emails (suffix match). */
export const BANK_DOMAINS = [
  "hdfcbank.net", "hdfcbank.com", "icicibank.com", "axisbank.com", "sbi.co.in", "kotak.com", "kotakbank.com",
  "yesbank.in", "idfcfirstbank.com", "indusind.com", "sc.com", "hsbc.co.in", "citi.com", "americanexpress.com",
  "aubank.in", "federalbank.co.in", "bankofbaroda.com", "pnb.co.in", "canarabank.com", "rblbank.com", "onecard.co",
];
export const PAYMENT_DOMAINS = ["paytm.com", "phonepe.com", "amazonpay.in", "mobikwik.com", "cred.club", "razorpay.com", "payu.in", "google.com"];
export const MERCHANT_DOMAINS = [
  "swiggy.in", "zomato.com", "amazon.in", "amazon.com", "flipkart.com", "myntra.com", "ajio.com", "nykaa.com", "meesho.com",
  "uber.com", "olacabs.com", "rapido.bike", "bigbasket.com", "blinkit.com", "zeptonow.com", "jiomart.com", "netflix.com",
  "spotify.com", "youtube.com", "apple.com", "bookmyshow.com", "makemytrip.com", "goibibo.com", "cleartrip.com",
  "irctc.co.in", "goindigo.in", "airindia.com", "redbus.in", "airtel.in", "jio.com", "tatacliq.com", "croma.com", "hotstar.com",
];

export type SenderTrust = "bank" | "payment" | "merchant" | "unknown";

export function senderTrust(domain: string): SenderTrust {
  const m = (list: string[]) => list.some((d) => domain === d || domain.endsWith(`.${d}`));
  if (m(BANK_DOMAINS)) return "bank";
  if (m(PAYMENT_DOMAINS)) return "payment";
  if (m(MERCHANT_DOMAINS)) return "merchant";
  return "unknown";
}

/** Gmail search used to find candidate emails (bounded by date by the caller). */
export function candidateQuery(afterISODate: string): string {
  const senders = [...BANK_DOMAINS, ...PAYMENT_DOMAINS.filter((d) => d !== "google.com"), ...MERCHANT_DOMAINS].map((d) => `from:${d}`);
  const subjects = ['"debited"', '"transaction alert"', '"spent"', '"payment successful"', '"order confirmed"', '"your order"', "receipt", "invoice", "refund", '"payment received"'];
  return `after:${afterISODate.replace(/-/g, "/")} -in:spam -in:trash (${senders.join(" OR ")} OR subject:(${subjects.join(" OR ")}) OR from:payments-noreply@google.com)`;
}

const RX = {
  otp: /\b(otp|one[- ]time password|verification code)\b/i,
  failed: /\b(failed|declined|unsuccessful|could not be processed|was not successful|reversed due to failure)\b/i,
  pending: /\b(pending|processing|awaiting|on hold)\b/i,
  refund: /\b(refund(ed)?|reversal|reversed|credited back|money back)\b/i,
  credit: /\b(credited|received from|deposit)\b/i,
  debit: /\b(debited|spent|withdrawn|charged|deducted|paid|payment of|purchase of|txn of|transaction of)\b/i,
  card: /\b(credit card|debit card|card ending|card no\.?|card xx|card \*+)\b/i,
  upi: /\b(upi|vpa|@ok\w+|@ybl|@paytm|@ibl|@axl|@upi)\b/i,
  order: /\b(order (confirmed|placed|summary|#|id|no)|your order|thank(s| you) for (your )?order(ing)?|order total|delivered)\b/i,
  receipt: /\b(receipt|invoice|tax invoice|bill (for|summary)|payment receipt)\b/i,
  paymentConf: /\b(payment (successful|received|confirmed|complete)|paid successfully|successfully paid)\b/i,
  statement: /\b(statement (for|is ready|generated)|e-?statement|minimum amount due|total amount due)\b/i,
  promo: /\b(% off|cashback offer|offer ends|sale|coupon|deal of the day|unsubscribe|exclusive offer|pre-approved|win)\b/i,
};

export function classify(e: Pick<DecodedEmail, "subject" | "text" | "senderDomain">): EmailType {
  const subj = e.subject;
  const head = `${subj}\n${e.text.slice(0, 1500)}`;
  const trust = senderTrust(e.senderDomain);
  if (RX.otp.test(subj) || (RX.otp.test(head) && !RX.debit.test(subj))) return "otp";
  if (RX.statement.test(head)) return "statement";
  if (RX.failed.test(subj) || (RX.failed.test(head) && !RX.debit.test(subj))) return "failed";
  if (RX.refund.test(head)) return "refund";
  const isDebit = RX.debit.test(head);
  if (RX.credit.test(subj) && !isDebit) return "irrelevant"; // money in: never income in this app
  if (RX.pending.test(subj)) return "pending";
  if (trust === "payment" && RX.paymentConf.test(subj)) return "payment_confirmation"; // wallet/UPI app receipt
  if (trust === "bank" || trust === "payment") {
    if (isDebit && RX.upi.test(head)) return "upi_alert";
    if (isDebit && RX.card.test(head)) return "card_alert";
    if (isDebit) return "bank_debit";
  }
  if (RX.order.test(head)) return "order_confirmation";
  if (RX.paymentConf.test(head)) return "payment_confirmation";
  if (RX.receipt.test(head)) return "receipt";
  if (isDebit && RX.upi.test(head)) return "upi_alert";
  if (isDebit && RX.card.test(head)) return "card_alert";
  if (RX.promo.test(head)) return "promotional";
  return "irrelevant";
}

export const EVIDENCE_FOR: Partial<Record<EmailType, EvidenceType>> = {
  bank_debit: "bank_debit", card_alert: "card_alert", upi_alert: "upi_alert", order_confirmation: "order_confirmation",
  payment_confirmation: "payment_confirmation", receipt: "receipt", refund: "refund_notice", pending: "other",
};

// --------------------------------------------------------------------------- amounts ---
const AMOUNT = /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)|([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:₹|rs\.?|inr)\b/gi;
const FOREIGN = /(?:usd|\$|eur|€|gbp|£|aed|sgd)\s*[0-9]/i;
const STRONG = /(debited|spent|charged|paid|payment of|amount|total|grand total|order total|refund(ed)?|txn of|transaction of|purchase of|you paid|amount paid)/i;
const WEAK = /(available (bal|limit)|avl bal|balance|limit|savings|discount|you saved|cashback|delivery fee|mrp|was)/i;

export interface AmountHit { minor: Paise; strong: boolean; weak: boolean; total: boolean; index: number }

export function findAmounts(text: string): AmountHit[] {
  const out: AmountHit[] = [];
  for (const m of text.matchAll(AMOUNT)) {
    const raw = (m[1] ?? m[2] ?? "").replace(/,/g, "");
    let minor: number;
    try { minor = parseToMinor(raw).minor; } catch { continue; }
    if (minor <= 0) continue;
    const before = text.slice(Math.max(0, m.index! - 60), m.index!);
    const after = text.slice(m.index! + m[0].length, m.index! + m[0].length + 25);
    out.push({ minor, strong: STRONG.test(before) || /^\s*(has been|was) (debited|charged|paid)/i.test(after), weak: WEAK.test(before.slice(-30)), total: /(grand |order |bill )?total|amount paid|you paid/i.test(before.slice(-30)), index: m.index! });
  }
  return out;
}

/** Pick the purchase amount: a strongly-labelled amount, else the largest non-balance amount. */
export function pickAmount(hits: AmountHit[]): { minor: Paise; certain: boolean; ambiguous: boolean } | null {
  const usable = hits.filter((h) => !h.weak);
  if (!usable.length) return null;
  const strong = usable.filter((h) => h.strong);
  if (strong.length) {
    // "Total"/"Grand total" style labels win over line items; take the last strong label's largest value.
    const vals = new Set(strong.map((h) => h.minor));
    const totalHit = strong.filter((h) => h.total).at(-1);
    const minor = totalHit?.minor ?? Math.max(...strong.map((h) => h.minor));
    return { minor, certain: true, ambiguous: !totalHit && vals.size > 1 };
  }
  const vals = [...new Set(usable.map((h) => h.minor))];
  return { minor: Math.max(...vals), certain: false, ambiguous: vals.length > 1 };
}

// ----------------------------------------------------------------- merchant / refs ---
const MERCHANT_PATTERNS = [
  /\b(?:at|to|towards|from merchant|merchant:?|info:?)\s+([A-Za-z0-9&'.* -]{3,40}?)(?=\s+(?:on|via|using|for|ref|txn|upi|is|has|\.|,)|[.,\n]|$)/i,
  /\bVPA\s+([a-z0-9._-]+@[a-z]+)/i,
  /\b([a-z0-9._-]+@(?:ok\w+|ybl|paytm|ibl|axl|upi|apl|icici|hdfcbank|sbi))\b/i,
];

export function extractMerchantText(e: Pick<DecodedEmail, "subject" | "text" | "from">, type: EmailType, trust: SenderTrust): string | null {
  // Merchant emails (orders, receipts): the sender is the merchant.
  if (trust === "merchant") {
    const name = e.from.replace(/<[^>]*>/, "").replace(/["']/g, "").trim();
    return name || null;
  }
  const hay = `${e.subject}\n${e.text.slice(0, 2000)}`;
  for (const rx of MERCHANT_PATTERNS) {
    const m = rx.exec(hay);
    if (m?.[1]) return m[1].trim().replace(/\s{2,}/g, " ");
  }
  return type === "payment_confirmation" || type === "receipt" ? e.from.replace(/<[^>]*>/, "").trim() || null : null;
}

export interface References { upiRef?: string; txnRef?: string; orderId?: string }

export function extractReferences(text: string): References {
  const r: References = {};
  // UPI references (RRN/UTR) are 12 digits; allow a short label in between ("UPI transaction reference number is").
  const upi = /\b(?:upi|rrn|utr)\b[^0-9\n]{0,45}?\b([0-9]{12})\b/i.exec(text);
  if (upi) r.upiRef = upi[1];
  const order = /\border\s*(?:id|no\.?|number|#)\s*[:#-]?\s*([A-Z0-9-]{6,30})\b/i.exec(text);
  if (order) r.orderId = order[1];
  const txn = /\b(?:transaction|txn|ref(?:erence)?)\s*(?:id|no\.?|number)\s*[:#-]?\s*([A-Z0-9]{6,30})\b/i.exec(text);
  if (txn && txn[1] !== r.upiRef) r.txnRef = txn[1];
  return r;
}

export function extractCardLast4(text: string): string | null {
  return /\b(?:card|a\/c|account)\s*(?:no\.?|number|ending(?: in| with)?|xx+|\*+)?\s*(?:x+|\*+)?\s*([0-9]{4})\b/i.exec(text)?.[1] ?? null;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** Transaction date written in the email (DD-MM-YYYY, DD/MM/YY, 12 Dec 2026, 2026-12-12); else null. */
export function extractDate(text: string): string | null {
  let m = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(text);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/.exec(text);
  if (m) {
    const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
    const mo = Number(m[2]), d = Number(m[1]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  m = /\b(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -,]*(20\d{2}|\d{2})\b/.exec(text);
  if (m && MONTHS[m[2]!.toLowerCase()]) {
    const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
    return `${y}-${String(MONTHS[m[2]!.toLowerCase()]).padStart(2, "0")}-${String(Number(m[1])).padStart(2, "0")}`;
  }
  m = /\b([A-Za-z]{3})[a-z]* (\d{1,2}),? (20\d{2})\b/.exec(text); // "Dec 09, 2026"
  if (m && MONTHS[m[1]!.toLowerCase()]) {
    return `${m[3]}-${String(MONTHS[m[1]!.toLowerCase()]).padStart(2, "0")}-${String(Number(m[2])).padStart(2, "0")}`;
  }
  return null;
}

// --------------------------------------------------------------------------- result ---
export interface Extraction {
  type: EmailType;
  evidenceType: EvidenceType | null;
  trust: SenderTrust;
  kind: "expense" | "refund";
  status: "completed" | "pending";
  amountPaise: Paise | null;
  /** Local date written in the email, if any (YYYY-MM-DD); else use the received time. */
  writtenDate: string | null;
  merchantRaw: string | null;
  merchant: MerchantResolution;
  references: References;
  cardLast4: string | null;
  paymentHint: "upi" | "credit_card" | "debit_card" | null;
  confidence: number;
  reasons: string[];
}

const BASE: Partial<Record<EmailType, number>> = {
  bank_debit: 0.6, card_alert: 0.6, upi_alert: 0.6, payment_confirmation: 0.5, order_confirmation: 0.45, receipt: 0.45, refund: 0.5, pending: 0.4,
};
const TRUST_BONUS: Record<SenderTrust, number> = { bank: 0.15, payment: 0.1, merchant: 0.1, unknown: -0.1 };
/** Unknown senders never auto-save (anti-spoofing). */
export const UNKNOWN_SENDER_CAP = 0.69;

export const IGNORED_TYPES: ReadonlySet<EmailType> = new Set(["failed", "otp", "statement", "promotional", "irrelevant"]);

export function extract(e: DecodedEmail): Extraction {
  const type = classify(e);
  const trust = senderTrust(e.senderDomain);
  const reasons: string[] = [];
  const text = `${e.subject}\n${e.text}`;
  const hits = findAmounts(text);
  const picked = pickAmount(hits);
  const merchantRaw = extractMerchantText(e, type, trust);
  const merchant = merchantRaw ? resolveMerchant(merchantRaw) : { kind: "none" as const };
  const references = extractReferences(text);
  const cardLast4 = extractCardLast4(text);
  const paymentHint = type === "upi_alert" || /\bupi\b/i.test(text) ? "upi" : /credit card/i.test(text) ? "credit_card" : /debit card/i.test(text) ? "debit_card" : null;

  let c = BASE[type] ?? 0;
  if (IGNORED_TYPES.has(type)) reasons.push(`Looks like ${type.replace("_", " ")} email`);
  c += TRUST_BONUS[trust];
  if (trust === "unknown") reasons.push("Sender is not a recognised bank, payment app or merchant");
  if (!picked) { c = Math.min(c, 0.3); reasons.push("No amount found"); }
  else {
    c += picked.certain ? 0.15 : 0;
    if (!picked.certain) reasons.push("Amount not clearly labelled");
    if (picked.ambiguous) { c -= 0.15; reasons.push("Several different amounts in the email"); }
  }
  if (FOREIGN.test(text) && !hits.length) { c = Math.min(c, 0.3); reasons.push("Amount is not in INR"); }
  if (merchant.kind === "platform" || merchant.kind === "alias") c += 0.1;
  else if (merchant.kind === "none") { c -= 0.05; reasons.push("Merchant not identified"); }
  if (references.upiRef || references.orderId || references.txnRef) c += 0.05;
  if (type === "pending") reasons.push("Payment is pending");
  if (trust === "unknown") c = Math.min(c, UNKNOWN_SENDER_CAP);
  const confidence = Math.max(0, Math.min(1, Number(c.toFixed(3))));

  return {
    type, evidenceType: EVIDENCE_FOR[type] ?? null, trust,
    kind: type === "refund" ? "refund" : "expense",
    status: type === "pending" ? "pending" : "completed",
    amountPaise: picked?.minor ?? null,
    writtenDate: extractDate(e.text.slice(0, 3000)),
    merchantRaw, merchant, references, cardLast4, paymentHint, confidence, reasons,
  };
}

/** The single reference stored on a transaction: bank-side ids first (they tie the debit to the bank). */
export function primaryReference(r: References): string | null {
  return r.upiRef ?? r.txnRef ?? r.orderId ?? null;
}
