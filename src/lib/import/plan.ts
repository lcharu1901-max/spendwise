/**
 * Decide what to do with each parsed statement row before anything is written.
 *
 * Status            | Default | Why
 * ------------------|---------|---------------------------------------------------------------
 * new               |   on    | No match anywhere.
 * imported          |   off   | Same row hash already imported (hard duplicate; cannot be re-imported).
 * likely_duplicate  |   off   | Matches an existing transaction (e.g. entered manually or from Gmail).
 * possible_duplicate|   off   | Weaker match; the user decides.
 * transfer          |   off   | Card bill payment / own-account transfer / investment: importing it would
 *                   |         | double-count purchases already on the card statement, or is not spend.
 * refund            |   on    | Money in that reads like a refund or reversal of a purchase.
 * credit            |   off   | Other money in (salary, interest, transfers in). Expense-only app: never
 *                   |         | imported as income; may only be imported as a refund by explicit choice.
 */
import { bestDuplicate, verdict, type DedupeCandidate } from "@/lib/transactions/dedupe";
import type { StatementRow } from "./csv";

export type RowStatus = "new" | "imported" | "likely_duplicate" | "possible_duplicate" | "transfer" | "refund" | "credit";
export type ImportKind = "expense" | "refund" | "reversal";

export interface ExistingTxn extends DedupeCandidate {
  id: string;
}

export interface PlannedRow extends StatementRow {
  status: RowStatus;
  kind: ImportKind;
  selected: boolean;
  merchantName: string | null;
  duplicateOf: { id: string; description: string; occurredAt: string; score: number } | null;
}

const TRANSFER = [
  /credit\s*card\s*(bill\s*)?payment/i,
  /\bcc\s*(bill\s*)?(payment|pymt|pmt)\b/i,
  /card\s*bill/i,
  /\bautopay\b.*\bcard\b/i,
  /self\s*transfer|own\s*a\/?c|to\s*self\b|\bself\b.*\btransfer/i,
  /\bsip\b|mutual\s*fund|\bmf\b.*(purchase|sip)|zerodha|groww\s*(mf|invest)|\bppf\b|fixed\s*deposit|\bfd\s*(booking|creation)/i,
  /payment\s*received.*thank\s*you/i,
];
const REVERSAL = /revers|\brev\b|chargeback|charge\s*back/i;
const REFUND = /refund|cashback\s*reversal|return(ed)?\b|cancell?(ed|ation)/i;

export function looksLikeTransfer(description: string): boolean {
  return TRANSFER.some((re) => re.test(description));
}

export function creditKind(description: string): ImportKind | null {
  if (REVERSAL.test(description)) return "reversal";
  if (REFUND.test(description)) return "refund";
  return null;
}

export interface PlanContext {
  importedHashes: ReadonlySet<string>;
  existing: readonly ExistingTxn[];
  /** Local date/time to instant in the user's timezone. */
  toInstant: (date: string, time: string) => Date;
  merchantFor: (description: string) => { key: string | null; name: string | null };
}

export function planRows(rows: readonly StatementRow[], ctx: PlanContext): PlannedRow[] {
  return rows.map((row) => {
    const merchant = ctx.merchantFor(row.description);
    const base = { ...row, merchantName: merchant.name, duplicateOf: null };

    if (ctx.importedHashes.has(row.hash)) {
      return { ...base, status: "imported", kind: row.direction === "debit" ? "expense" : "refund", selected: false };
    }

    let kind: ImportKind;
    let status: RowStatus;
    if (row.direction === "credit") {
      const k = creditKind(row.description);
      kind = k ?? "refund";
      status = looksLikeTransfer(row.description) ? "transfer" : k ? "refund" : "credit";
    } else {
      kind = "expense";
      status = looksLikeTransfer(row.description) ? "transfer" : "new";
    }

    // Soft duplicates against what the user already has (manual / Gmail / other statements).
    const candidate: DedupeCandidate = {
      occurredAt: ctx.toInstant(row.date, row.time ?? "12:00"),
      amountPaise: row.amountPaise,
      // Refunds and reversals both mean money back for the same purchase.
      kind: kind === "reversal" ? "refund" : kind,
      description: row.description,
      reference: row.reference,
      merchantKey: merchant.key,
    };
    const pool = ctx.existing.map((e) => (e.kind === "reversal" ? { ...e, kind: "refund" as const } : e));
    const best = bestDuplicate(candidate, pool);
    const v = best ? verdict(best.score) : "none";
    const duplicateOf = best && v !== "none"
      ? { id: best.match.id, description: best.match.description, occurredAt: best.match.occurredAt.toISOString(), score: best.score }
      : null;
    if (duplicateOf && (status === "new" || status === "refund")) status = v === "likely" ? "likely_duplicate" : "possible_duplicate";

    return { ...base, kind, status, duplicateOf, selected: status === "new" || status === "refund" };
  });
}

export interface PlanSummary {
  total: number;
  byStatus: Record<RowStatus, number>;
  selectedExpensePaise: number;
  selectedRefundPaise: number;
}

export function summarisePlan(rows: readonly Pick<PlannedRow, "status" | "selected" | "kind" | "amountPaise">[]): PlanSummary {
  const byStatus: Record<RowStatus, number> = { new: 0, imported: 0, likely_duplicate: 0, possible_duplicate: 0, transfer: 0, refund: 0, credit: 0 };
  let selectedExpensePaise = 0, selectedRefundPaise = 0;
  for (const r of rows) {
    byStatus[r.status]++;
    if (!r.selected) continue;
    if (r.kind === "expense") selectedExpensePaise += r.amountPaise;
    else selectedRefundPaise += r.amountPaise;
  }
  return { total: rows.length, byStatus, selectedExpensePaise, selectedRefundPaise };
}
