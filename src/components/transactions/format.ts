import type { TxnRow } from "@/server/transactions";

export type ListRow = TxnRow & { refundedPaise: number };

/** Minor units -> plain decimal text for an input ("1234.50"), integer arithmetic only. */
export function minorToInput(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const frac = abs % 100;
  return `${sign}${Math.trunc(abs / 100)}${frac ? `.${String(frac).padStart(2, "0")}` : ""}`;
}

/** Today's date (YYYY-MM-DD) and time (HH:MM) on the user's wall clock. */
export function nowLocal(timezone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

export function localParts(iso: string, timezone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

export const KIND_LABEL = { expense: "Expense", refund: "Refund", reversal: "Reversal" } as const;
export const STATUS_LABEL = { completed: "Completed", pending: "Pending", failed: "Failed", cancelled: "Cancelled" } as const;
export const SOURCE_LABEL = { manual: "Manual", gmail: "Gmail", csv: "Statement import" } as const;
