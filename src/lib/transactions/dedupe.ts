/**
 * Duplicate detection.
 *
 * Hard duplicates (same external record imported twice) are prevented by the DB
 * (transaction_sources unique key). This module scores SOFT duplicates: different
 * records that describe the same purchase (a manual entry and a bank statement
 * row, an order email and a debit alert).
 */
import { cleanDescription } from "@/lib/merchants/normalize";
import type { Paise } from "@/lib/money";

export interface DedupeCandidate {
  occurredAt: Date;
  amountPaise: Paise;
  kind: "expense" | "refund" | "reversal";
  description: string;
  reference?: string | null;
  merchantKey?: string | null; // merchant id or normalised slug
}

/** Cheap fingerprint stored on transactions: same amount on the same local day. */
export function dedupeKey(amountPaise: Paise, localDate: string): string {
  return `${amountPaise}:${localDate}`;
}

function tokens(s: string): Set<string> {
  return new Set(cleanDescription(s).toLowerCase().split(" ").filter((t) => t.length > 1));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

const normRef = (r?: string | null) => (r ?? "").replace(/[^a-z0-9]/gi, "").toLowerCase();

/**
 * 0..1 likelihood that `a` and `b` are the same purchase.
 * Different amounts or kinds are never duplicates.
 */
export function duplicateScore(a: DedupeCandidate, b: DedupeCandidate): number {
  if (a.amountPaise !== b.amountPaise || a.kind !== b.kind) return 0;
  const hours = Math.abs(a.occurredAt.getTime() - b.occurredAt.getTime()) / 3_600_000;
  if (hours > 72) return 0;

  let score = hours <= 1 ? 0.4 : hours <= 24 ? 0.3 : 0.15;

  // Both sides carry a reference. Equal -> same purchase. Different -> could be two purchases, or one
  // purchase described by different id types (order id in an email vs UTR on a bank alert), so the
  // score is capped below "likely": a human decides, nothing is merged or skipped silently.
  const ra = normRef(a.reference), rb = normRef(b.reference);
  const refsConflict = ra.length >= 6 && rb.length >= 6 && !(ra === rb || ra.endsWith(rb) || rb.endsWith(ra));
  if (ra.length >= 6 && rb.length >= 6 && !refsConflict) return 1; // same UTR / order id

  if (a.merchantKey && b.merchantKey) score += a.merchantKey === b.merchantKey ? 0.35 : -0.35;
  else score += 0.05;

  score += 0.25 * jaccard(tokens(a.description), tokens(b.description));
  if (refsConflict) score = Math.min(score, DUPLICATE_LIKELY - 0.05);
  return Math.max(0, Math.min(1, Number(score.toFixed(3))));
}

export const DUPLICATE_LIKELY = 0.7;
export const DUPLICATE_POSSIBLE = 0.45;

export type DuplicateVerdict = "likely" | "possible" | "none";
export function verdict(score: number): DuplicateVerdict {
  return score >= DUPLICATE_LIKELY ? "likely" : score >= DUPLICATE_POSSIBLE ? "possible" : "none";
}

export function bestDuplicate<T extends DedupeCandidate>(candidate: DedupeCandidate, existing: readonly T[]): { match: T; score: number } | null {
  let best: { match: T; score: number } | null = null;
  for (const e of existing) {
    const s = duplicateScore(candidate, e);
    if (s > 0 && (!best || s > best.score)) best = { match: e, score: s };
  }
  return best;
}
