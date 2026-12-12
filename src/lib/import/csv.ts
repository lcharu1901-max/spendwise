/**
 * Bank / card statement CSV parsing.
 *
 * - Finds the header row even when statements start with account preamble lines.
 * - Auto-detects columns (date, description, debit/credit or amount + Dr/Cr, reference).
 * - Parses Indian date formats; resolves day-first vs month-first per file.
 * - Amounts go straight to paise (no floats).
 * - Credits (money in) are classified separately: this app is expense-only, so
 *   credits are never imported unless the user explicitly selects them as refunds.
 * - Each row gets a deterministic hash so re-importing the same file is a no-op.
 */
import { createHash } from "node:crypto";
import Papa from "papaparse";
import { cleanDescription } from "@/lib/merchants/normalize";
import { MoneyParseError, parseToMinor } from "@/lib/money";

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_ROWS = 5000;

export type ColumnRole = "date" | "time" | "description" | "amount" | "debit" | "credit" | "drcr" | "reference";
export type Mapping = Partial<Record<ColumnRole, number>>;
export type DateOrder = "dmy" | "mdy" | "ymd";

const HEADER_PATTERNS: Record<ColumnRole, RegExp[]> = {
  date: [/^(txn|tran|transaction|posting|value)?\s*\.?\s*date$/i, /^date$/i, /transaction date/i, /^txn dt$/i],
  time: [/^time$/i, /transaction time/i],
  description: [/narration/i, /description/i, /particulars/i, /remarks/i, /transaction details/i, /details/i, /merchant/i],
  amount: [/^amount/i, /^amt/i, /transaction amount/i, /amount \(inr\)/i],
  debit: [/withdrawal/i, /^debit/i, /\bdr\b.*amount/i, /amount.*\bdr\b/i, /paid out/i],
  credit: [/deposit/i, /^credit/i, /\bcr\b.*amount/i, /amount.*\bcr\b/i, /paid in/i],
  drcr: [/^dr\s*\/\s*cr$/i, /^cr\s*\/\s*dr$/i, /^type$/i, /debit\s*\/\s*credit/i, /^dr\/cr$/i],
  reference: [/ref/i, /cheque/i, /chq/i, /utr/i, /transaction id/i],
};
// Columns we deliberately never use (no balances in an expense-only app).
const IGNORE = [/balance/i, /value\s*d(a)?t(e)?/i];

export interface ParsedFile {
  headerRowIndex: number;
  headers: string[];
  rows: string[][];
}

export function readCsv(text: string): ParsedFile {
  const res = Papa.parse<string[]>(text.replace(/^﻿/, ""), { skipEmptyLines: "greedy" });
  const all = (res.data ?? []).map((r) => r.map((c) => (c ?? "").trim()));
  let headerRowIndex = 0;
  for (let i = 0; i < Math.min(all.length, 40); i++) {
    const m = detectMapping(all[i]!);
    if (m.date !== undefined && m.description !== undefined && (m.amount !== undefined || m.debit !== undefined)) {
      headerRowIndex = i;
      break;
    }
  }
  const headers = all[headerRowIndex] ?? [];
  const rows = all
    .slice(headerRowIndex + 1)
    .filter((r) => r.some((c) => c !== "") && !/^(opening|closing) balance|^total|statement summary|^\*+/i.test(r[0] ?? ""));
  return { headerRowIndex, headers, rows };
}

export function detectMapping(headers: string[]): Mapping {
  const m: Mapping = {};
  const used = new Set<number>();
  const order: ColumnRole[] = ["drcr", "debit", "credit", "date", "time", "description", "amount", "reference"];
  for (const role of order) {
    for (let i = 0; i < headers.length; i++) {
      const h = headers[i]!.trim();
      if (!h || used.has(i) || IGNORE.some((re) => re.test(h))) continue;
      if (HEADER_PATTERNS[role].some((re) => re.test(h))) {
        m[role] = i;
        used.add(i);
        break;
      }
    }
  }
  return m;
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/** Decide day-first vs month-first from the whole column. India defaults to day-first. */
export function detectDateOrder(values: string[]): DateOrder {
  let dayFirst = 0, monthFirst = 0, ymd = 0;
  for (const v of values) {
    const m = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(v.trim());
    if (!m) continue;
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (m[1]!.length === 4) ymd++;
    else if (a > 12) dayFirst++;
    else if (b > 12) monthFirst++;
  }
  if (ymd > 0 && ymd >= dayFirst + monthFirst) return "ymd";
  return monthFirst > dayFirst ? "mdy" : "dmy";
}

const pad = (n: number) => String(n).padStart(2, "0");
function validYmd(y: number, mo: number, d: number): string | null {
  if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1) return null;
  const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return d > dim ? null : `${y}-${pad(mo)}-${pad(d)}`;
}
const year4 = (y: number) => (y < 100 ? 2000 + y : y);

/** Parse a statement date (+ optional embedded time) to local YYYY-MM-DD and HH:MM. */
export function parseStatementDate(value: string, order: DateOrder): { date: string; time: string | null } | null {
  const v = value.trim();
  const timeMatch = /(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/i.exec(v);
  let time: string | null = null;
  if (timeMatch) {
    let h = Number(timeMatch[1]);
    const ap = timeMatch[3]?.toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    if (h <= 23) time = `${pad(h)}:${timeMatch[2]}`;
  }
  let m = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(v);
  if (m) {
    const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const date =
      m[1]!.length === 4 ? validYmd(a, b, c)
      : order === "mdy" ? validYmd(year4(c), a, b)
      : validYmd(year4(c), b, a);
    return date ? { date, time } : null;
  }
  // 12 Dec 2026 / 12-Dec-26 / 12 December 2026
  m = /^(\d{1,2})[\s/-]+([a-z]{3,9})[\s/,-]+(\d{2,4})/i.exec(v);
  if (m) {
    const mo = MONTHS[m[2]!.toLowerCase().slice(0, m[2]!.toLowerCase().startsWith("sept") ? 4 : 3)];
    const date = mo ? validYmd(year4(Number(m[3])), mo, Number(m[1])) : null;
    return date ? { date, time } : null;
  }
  // Dec 12, 2026
  m = /^([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/i.exec(v);
  if (m) {
    const mo = MONTHS[m[1]!.toLowerCase().slice(0, 3)];
    const date = mo ? validYmd(Number(m[3]), mo, Number(m[2])) : null;
    return date ? { date, time } : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------
export type Direction = "debit" | "credit";

export interface StatementRow {
  index: number; // 0-based index into ParsedFile.rows
  date: string;
  time: string | null;
  description: string;
  amountPaise: number;
  direction: Direction;
  reference: string | null;
  hash: string;
}

export interface RowError {
  index: number;
  message: string;
  raw: string[];
}

function amountOf(cell: string | undefined): { minor: number; negative: boolean } | null {
  const c = (cell ?? "").trim();
  if (!c || c === "-" || c === "--") return null;
  return parseToMinor(c);
}

export function extractRows(file: ParsedFile, mapping: Mapping, order: DateOrder): { rows: StatementRow[]; errors: RowError[] } {
  const rows: StatementRow[] = [];
  const errors: RowError[] = [];
  const seen = new Map<string, number>();

  file.rows.slice(0, MAX_ROWS).forEach((r, index) => {
    const fail = (message: string) => errors.push({ index, message, raw: r });
    if (mapping.date === undefined || mapping.description === undefined) return fail("Date and description columns are required");

    const d = parseStatementDate(r[mapping.date] ?? "", order);
    if (!d) return fail(`Unrecognised date "${r[mapping.date] ?? ""}"`);
    const time = mapping.time !== undefined ? parseStatementDate(`2000-01-01 ${r[mapping.time] ?? ""}`, "ymd")?.time ?? d.time : d.time;

    const description = (r[mapping.description] ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
    if (!description) return fail("Missing description");

    let amountPaise: number;
    let direction: Direction;
    try {
      if (mapping.debit !== undefined || mapping.credit !== undefined) {
        const dr = amountOf(mapping.debit !== undefined ? r[mapping.debit] : undefined);
        const cr = amountOf(mapping.credit !== undefined ? r[mapping.credit] : undefined);
        if (dr && dr.minor > 0) { amountPaise = dr.minor; direction = dr.negative ? "credit" : "debit"; }
        else if (cr && cr.minor > 0) { amountPaise = cr.minor; direction = cr.negative ? "debit" : "credit"; }
        else return fail("No amount");
      } else if (mapping.amount !== undefined) {
        const a = amountOf(r[mapping.amount]);
        if (!a || a.minor === 0) return fail("No amount");
        amountPaise = a.minor;
        const flag = mapping.drcr !== undefined ? (r[mapping.drcr] ?? "").trim().toLowerCase() : "";
        direction = /^(cr|credit|c)$/.test(flag) ? "credit" : /^(dr|debit|d)$/.test(flag) ? "debit" : a.negative ? "credit" : "debit";
      } else {
        return fail("Map an amount column, or debit and credit columns");
      }
    } catch (e) {
      return fail(e instanceof MoneyParseError ? e.message : "Invalid amount");
    }

    const reference = mapping.reference !== undefined ? (r[mapping.reference] ?? "").trim().slice(0, 120) || null : null;
    if (reference && /^0+$/.test(reference)) { /* placeholder refs like 000000 carry no information */ }

    // Identical rows inside one file are real repeat purchases; the occurrence number keeps them distinct
    // while still making a re-import of the same file produce the same hashes.
    const base = [d.date, time ?? "", amountPaise, direction, cleanDescription(description).toLowerCase(), reference ?? ""].join("|");
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    const hash = createHash("sha256").update(`${base}#${occurrence}`).digest("hex").slice(0, 40);

    rows.push({ index, date: d.date, time, description, amountPaise, direction, reference, hash });
  });

  if (file.rows.length > MAX_ROWS) errors.push({ index: MAX_ROWS, message: `Only the first ${MAX_ROWS} rows are imported`, raw: [] });
  return { rows, errors };
}
