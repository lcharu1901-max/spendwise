import type { BreakdownRow } from "@/lib/analytics/summary";
import type { RankedRow } from "@/lib/analytics/overview";
import type { RefMaps } from "@/server/spend-data";

export function categoryRows(rows: BreakdownRow[], refs: RefMaps): RankedRow[] {
  return rows.filter((r) => r.net > 0 || r.gross > 0).map((r) => ({
    id: r.key, name: r.key ? refs.categories.get(r.key)?.name ?? "Unknown category" : "Uncategorised",
    icon: r.key ? refs.categories.get(r.key)?.icon ?? null : "circle-dashed",
    net: r.net, gross: r.gross, refunds: r.refunds, count: r.expenseCount + r.refundCount, share: r.share, averageExpense: r.averageExpense,
  }));
}

export const fmtDay = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
export const fmtMonth = (iso: string, year = false) =>
  new Intl.DateTimeFormat("en-IN", { month: year ? "long" : "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
