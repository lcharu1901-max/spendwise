/**
 * Evidence matching: is this email about a purchase we already have?
 *
 * "Never count an order confirmation, payment notification and bank debit alert for the same
 * purchase as three separate expenses." Each email becomes EVIDENCE on one transaction. Matching
 * works across sources too, so a Gmail debit alert attaches to the same purchase imported from a
 * bank statement or entered by hand.
 *
 * Rules (amounts must be equal and kinds the same):
 *   - same reference of the same type (UPI ref, order id, txn id) → certain match;
 *   - a different reference of the same type → never the same purchase;
 *   - known, different merchants → never the same purchase;
 *   - the transaction already has this kind of evidence from Gmail (two debit alerts for ₹250 on
 *     one day are usually two coffees) → strongly penalised;
 *   - otherwise score by time gap, merchant agreement and complementary evidence.
 */
import type { Paise } from "@/lib/money";
import type { EvidenceType, References } from "./parse";

export interface ExistingTxn {
  id: string;
  occurredAt: Date;
  amountPaise: Paise;
  kind: "expense" | "refund" | "reversal";
  merchantKey: string | null; // merchant slug
  reference: string | null;
  evidence: EvidenceType[]; // evidence types already attached from Gmail
  source: "manual" | "gmail" | "csv";
}

export interface Candidate {
  occurredAt: Date;
  amountPaise: Paise;
  kind: "expense" | "refund";
  merchantKey: string | null;
  references: References;
  evidenceType: EvidenceType;
}

export const MERGE_THRESHOLD = 0.7;
export const POSSIBLE_THRESHOLD = 0.45;
const WINDOW_HOURS = 72;

const norm = (s: string | null | undefined) => (s ?? "").replace(/[^a-z0-9]/gi, "").toLowerCase();

export function matchScore(c: Candidate, t: ExistingTxn): number {
  if (c.amountPaise !== t.amountPaise) return 0;
  if (c.kind !== (t.kind === "reversal" ? "refund" : t.kind)) return 0;
  const hours = Math.abs(c.occurredAt.getTime() - t.occurredAt.getTime()) / 3_600_000;
  if (hours > WINDOW_HOURS) return 0;

  const tref = norm(t.reference);
  const refs = [c.references.upiRef, c.references.txnRef, c.references.orderId].map(norm).filter((r) => r.length >= 6);
  if (tref.length >= 6 && refs.some((r) => r === tref || r.endsWith(tref) || tref.endsWith(r))) return 1;
  // Two different bank references (12-digit UPI RRN/UTR) mean two different payments. Order ids are not
  // compared this way: a merchant's order id and a bank's reference for the same purchase legitimately differ.
  const upi = norm(c.references.upiRef);
  if (/^\d{12}$/.test(upi) && /^\d{12}$/.test(tref) && upi !== tref) return 0;

  if (c.merchantKey && t.merchantKey && c.merchantKey !== t.merchantKey) return 0;

  let s = hours <= 2 ? 0.55 : hours <= 24 ? 0.45 : 0.3;
  if (c.merchantKey && t.merchantKey) s += 0.3;
  else s += 0.1;
  if (t.evidence.includes(c.evidenceType)) s -= 0.45;
  else if (t.evidence.length || t.source !== "gmail") s += 0.1; // complementary evidence or another source
  return Math.max(0, Math.min(1, Number(s.toFixed(3))));
}

export function bestMatch(c: Candidate, existing: readonly ExistingTxn[]): { txn: ExistingTxn; score: number } | null {
  let best: { txn: ExistingTxn; score: number } | null = null;
  for (const t of existing) {
    const s = matchScore(c, t);
    if (s > 0 && (!best || s > best.score)) best = { txn: t, score: s };
  }
  return best;
}

export type Decision =
  | { action: "ignore"; reason: string }
  | { action: "merge"; transactionId: string; score: number }
  | { action: "create"; status: "completed" | "pending" }
  | { action: "review"; reasons: string[]; possibleDuplicateOf: string | null };

/**
 * Final routing for one extracted email.
 * @param autoSave user's gmail_auto_save_threshold; @param review user's gmail_review_threshold
 */
export function decide(
  ex: { ignored: boolean; ignoreReason?: string; amountPaise: Paise | null; confidence: number; reasons: string[]; status: "completed" | "pending" },
  match: { txn: ExistingTxn; score: number } | null,
  thresholds: { autoSave: number; review: number },
): Decision {
  if (ex.ignored) return { action: "ignore", reason: ex.ignoreReason ?? "Not a purchase" };
  if (!ex.amountPaise) return ex.confidence >= thresholds.review ? { action: "review", reasons: ex.reasons, possibleDuplicateOf: null } : { action: "ignore", reason: "No amount" };
  if (match && match.score >= MERGE_THRESHOLD && ex.confidence >= thresholds.review) return { action: "merge", transactionId: match.txn.id, score: match.score };
  if (ex.confidence < thresholds.review) return { action: "ignore", reason: "Low confidence" };
  const possible = match && match.score >= POSSIBLE_THRESHOLD ? match.txn.id : null;
  if (possible) return { action: "review", reasons: [...ex.reasons, "May be the same purchase as an existing transaction"], possibleDuplicateOf: possible };
  if (ex.confidence >= thresholds.autoSave) return { action: "create", status: ex.status };
  return { action: "review", reasons: ex.reasons.length ? ex.reasons : ["Confidence below your auto-save threshold"], possibleDuplicateOf: null };
}
