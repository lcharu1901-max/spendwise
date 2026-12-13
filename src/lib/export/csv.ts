/**
 * CSV writing (RFC 4180) with spreadsheet formula-injection protection: cells starting with
 * = + - @ tab or CR are prefixed with an apostrophe so Excel/Sheets treat them as text.
 * Amounts are written from integer paise as exact decimal strings (never floats).
 */
export function csvCell(v: string | number | boolean | null | undefined): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** 123456 paise → "1234.56" (exact). */
export function minorToDecimal(minor: number, decimals = 2): string {
  const neg = minor < 0;
  const abs = Math.abs(Math.trunc(minor)).toString().padStart(decimals + 1, "0");
  return `${neg ? "-" : ""}${abs.slice(0, -decimals)}.${abs.slice(-decimals)}`;
}
