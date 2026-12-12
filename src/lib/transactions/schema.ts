/**
 * Validation for transaction input from forms. Amounts are parsed straight into
 * paise; dates and times are interpreted on the user's local wall clock.
 */
import { TZDate } from "@date-fns/tz";
import { z } from "zod";
import { amountInputSchema } from "@/lib/money";

export const TXN_KINDS = ["expense", "refund", "reversal"] as const;
export const TXN_STATUSES = ["completed", "pending", "failed", "cancelled"] as const;
export const TXN_SOURCES = ["manual", "gmail", "csv"] as const;
export const PAYMENT_TYPES = ["upi", "credit_card", "debit_card", "net_banking", "wallet", "cash", "bnpl", "other"] as const;

const emptyToNull = (v: unknown) => (v === "" || v === undefined || v === "none" ? null : v);
const optionalUuid = z.preprocess(emptyToNull, z.uuid().nullable());
const optionalText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" ? v.trim() || null : v ?? null), z.string().max(max).nullable());

export const tagsSchema = z
  .preprocess((v) => {
    const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
    return [...new Set(list.map((t) => String(t).trim().toLowerCase().replace(/^#/, "")).filter(Boolean))];
  }, z.array(z.string().max(30, "Tags are limited to 30 characters").regex(/^[\p{L}\p{N} _-]+$/u, "Tags may contain letters, numbers, spaces, - and _")).max(20, "Up to 20 tags"));

const checkbox = z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean());

export const transactionFormSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
    time: z.preprocess((v) => (v === "" || v == null ? "12:00" : v), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Invalid time")),
    description: z.string().trim().min(1, "Add a description").max(500),
    amount: amountInputSchema,
    kind: z.enum(TXN_KINDS).default("expense"),
    status: z.enum(TXN_STATUSES).default("completed"),
    categoryId: optionalUuid,
    merchantId: optionalUuid,
    /** Free-text merchant when no existing merchant is selected (resolved / created server-side). */
    merchantName: optionalText(80),
    paymentMethodId: optionalUuid,
    reference: optionalText(120),
    notes: optionalText(2000),
    tags: tagsSchema,
    isExcluded: checkbox,
  });

export type TransactionFormInput = z.input<typeof transactionFormSchema>;
export type TransactionForm = z.output<typeof transactionFormSchema>;

/** Local wall-clock date + time in `zone` -> absolute instant. Throws on impossible dates. */
export function localDateTimeToInstant(date: string, time: string, zone: string): Date {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const [h, mi] = time.split(":").map(Number) as [number, number];
  const local = new TZDate(y, mo - 1, d, h, mi, 0, zone);
  if (local.getFullYear() !== y || local.getMonth() !== mo - 1 || local.getDate() !== d) throw new Error("Invalid date");
  return new Date(local.getTime());
}

/** Instant -> local { date: YYYY-MM-DD, time: HH:MM } for editing forms. */
export function instantToLocalParts(instant: Date, zone: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

/** Transactions may be dated up to 1 day ahead (timezone slack), never further. */
export function isTooFarInFuture(instant: Date, now: Date): boolean {
  return instant.getTime() > now.getTime() + 24 * 3600 * 1000;
}

export function formDataToObject(fd: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") out[k] = v;
  return out;
}

export const categoryFormSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(60),
  icon: optionalText(40),
  isDiscretionary: checkbox,
});

export const merchantFormSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  defaultCategoryId: optionalUuid,
});

export const aliasFormSchema = z.object({
  merchantId: z.uuid(),
  pattern: z.string().trim().min(2, "At least 2 characters").max(200),
  matchType: z.enum(["exact", "prefix", "contains"]).default("contains"),
});

export const paymentMethodFormSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(60),
  type: z.enum(PAYMENT_TYPES),
  provider: optionalText(60),
  last4: z.preprocess(emptyToNull, z.string().regex(/^\d{4}$/, "Last 4 digits only").nullable()),
});
