/**
 * Money utilities. All amounts are integer minor units ("paise" for INR).
 *
 * Rules:
 *  - Never parse user input with parseFloat / Number() and multiply by 100:
 *    0.29 * 100 === 28.999999999999996. We parse the decimal string directly.
 *  - Never store or sum floats. Sums of safe integers stay exact up to 2^53,
 *    i.e. ~₹90 trillion, far beyond personal spending.
 *  - Formatting is the only place minor units become a decimal.
 */
import { z } from "zod";

export type Paise = number; // integer minor units; kept as number (safe-integer range is checked)

export const SUPPORTED_CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD"] as const;
export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];

/** Minor-unit exponent per currency. All supported currencies use 2. */
const MINOR_DIGITS: Record<CurrencyCode, number> = { INR: 2, USD: 2, EUR: 2, GBP: 2, AED: 2, SGD: 2 };

const LOCALE_FOR: Record<CurrencyCode, string> = {
  INR: "en-IN", USD: "en-US", EUR: "en-IE", GBP: "en-GB", AED: "en-AE", SGD: "en-SG",
};

/** Upper bound matches the DB check constraint (< ₹1,000 crore). */
export const MAX_AMOUNT_MINOR = 100_000_000_000 - 1;

export class MoneyParseError extends Error {}

/**
 * Parse a human-entered or statement amount into minor units, exactly.
 * Accepts: "450", "450.5", "1,299.00", "₹ 1,29,999.99", "Rs. 450", "INR 450", "-450" (sign returned separately).
 * Rejects more than `digits` fractional digits rather than silently rounding.
 */
export function parseToMinor(input: string | number, currency: CurrencyCode = "INR"): { minor: Paise; negative: boolean } {
  const digits = MINOR_DIGITS[currency];
  let s = typeof input === "number" ? numberToPlainString(input) : input;
  let negative = false;
  s = s.trim().replace(/^(?:inr|rs\.?|₹|usd|\$|eur|€|gbp|£|aed|sgd)\s*/i, "");
  // Bank statement suffixes: "Dr" = debit (spend), "Cr" = credit (money in -> treated as negative).
  const suffix = /\s*(inr|cr|dr)\.?$/i.exec(s);
  if (suffix) {
    if (suffix[1]!.toLowerCase() === "cr") negative = true;
    s = s.slice(0, suffix.index);
  }
  s = s.replace(/[,\s_]/g, "");
  if (s.startsWith("(") && s.endsWith(")")) { negative = true; s = s.slice(1, -1); }
  if (s.startsWith("-")) { negative = !negative; s = s.slice(1); }
  else if (s.startsWith("+")) s = s.slice(1);
  // Currency symbol may follow the sign: "-₹450"
  s = s.replace(/^(?:₹|\$|€|£)/, "");

  const m = /^(\d+)(?:\.(\d*))?$/.exec(s);
  if (!m) throw new MoneyParseError(`Not a valid amount: "${String(input)}"`);
  const whole = m[1]!;
  const frac = m[2] ?? "";
  if (frac.length > digits) {
    // Allow trailing zeros beyond precision ("450.000"), reject real sub-paise values.
    if (/[1-9]/.test(frac.slice(digits))) throw new MoneyParseError(`Amount has more than ${digits} decimal places: "${String(input)}"`);
  }
  const fracPadded = (frac + "0".repeat(digits)).slice(0, digits);
  const minorStr = (whole.replace(/^0+(?=\d)/, "") + fracPadded).replace(/^0+(?=\d)/, "");
  const minor = Number(minorStr);
  if (!Number.isSafeInteger(minor) || minor > MAX_AMOUNT_MINOR) throw new MoneyParseError("Amount is too large");
  return { minor, negative };
}

function numberToPlainString(n: number): string {
  if (!Number.isFinite(n)) throw new MoneyParseError("Amount must be finite");
  // toFixed(6) avoids exponent notation; float artefacts beyond 2dp are then
  // caught by the fractional-digit check instead of being silently rounded.
  return n.toFixed(6).replace(/\.?0+$/, "");
}

/** Strictly positive integer paise — the DB invariant for amount columns. */
export const paiseSchema = z
  .number()
  .int("Amount must be a whole number of paise")
  .positive("Amount must be greater than zero")
  .max(MAX_AMOUNT_MINOR, "Amount is too large");

/** User-entered amount string ("1,299.50") -> positive paise. */
export const amountInputSchema = z.string().trim().min(1, "Enter an amount").transform((v, ctx) => {
  try {
    const { minor, negative } = parseToMinor(v);
    if (negative || minor === 0) {
      ctx.addIssue({ code: "custom", message: "Amount must be greater than zero" });
      return z.NEVER;
    }
    return minor;
  } catch (e) {
    ctx.addIssue({ code: "custom", message: e instanceof Error ? e.message : "Invalid amount" });
    return z.NEVER;
  }
});

const fmtCache = new Map<string, Intl.NumberFormat>();
function formatter(currency: CurrencyCode, opts: { compact?: boolean; decimals?: boolean }) {
  const key = `${currency}|${opts.compact ? 1 : 0}|${opts.decimals ? 1 : 0}`;
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(LOCALE_FOR[currency], {
      style: "currency",
      currency,
      notation: opts.compact ? "compact" : "standard",
      minimumFractionDigits: opts.compact ? 0 : opts.decimals ? 2 : 0,
      maximumFractionDigits: opts.compact ? 1 : opts.decimals ? 2 : 0,
    });
    fmtCache.set(key, f);
  }
  return f;
}

/**
 * Format minor units for display. Uses Indian digit grouping for INR (₹1,29,999).
 * `decimals: "auto"` shows paise only when non-zero.
 */
export function formatMoney(
  minor: Paise,
  currency: CurrencyCode = "INR",
  opts: { compact?: boolean; decimals?: boolean | "auto"; signed?: boolean } = {},
): string {
  const digits = MINOR_DIGITS[currency];
  const showDecimals = opts.decimals === "auto" || opts.decimals === undefined ? minor % 10 ** digits !== 0 : opts.decimals;
  const major = minor / 10 ** digits; // display only
  const s = formatter(currency, { compact: opts.compact, decimals: showDecimals }).format(Math.abs(major));
  if (minor < 0) return `−${s}`;
  if (opts.signed && minor > 0) return `+${s}`;
  return s;
}

/** Exact integer sum. Throws if any input is not a safe integer. */
export function sumMinor(values: Iterable<Paise>): Paise {
  let total = 0;
  for (const v of values) {
    if (!Number.isSafeInteger(v)) throw new Error(`Non-integer money value: ${v}`);
    total += v;
  }
  if (!Number.isSafeInteger(total)) throw new Error("Money sum overflow");
  return total;
}

/**
 * Split `total` into integer shares proportional to `weights` (largest-remainder),
 * guaranteeing the shares sum exactly to `total`. Used for daily averages that
 * must reconcile with totals and for savings projections.
 */
export function allocate(total: Paise, weights: number[]): Paise[] {
  const wsum = weights.reduce((a, b) => a + b, 0);
  if (wsum <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / wsum);
  const floors = raw.map(Math.floor);
  let rem = total - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f);
  for (const { i } of order) {
    if (rem <= 0) break;
    floors[i]! += 1;
    rem -= 1;
  }
  return floors;
}

/** Average in minor units, rounded half-up to a whole paisa (display/analytics only). */
export function averageMinor(total: Paise, count: number): Paise {
  if (count <= 0) return 0;
  return Math.round(total / count);
}
