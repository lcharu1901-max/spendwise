import { formatMoney, type CurrencyCode } from "@/lib/money";
import type { TxnSummary } from "@/server/transactions";

/** Totals for the current filter. Counted = completed and not excluded (ARCHITECTURE §5). */
export function SummaryBar({ summary, currency }: { summary: TxnSummary; currency: CurrencyCode }) {
  const items = [
    { label: "Spend", value: formatMoney(summary.gross, currency), sub: `${summary.expenseCount} expense${summary.expenseCount === 1 ? "" : "s"}` },
    { label: "Refunds", value: summary.refunds ? `−${formatMoney(summary.refunds, currency)}` : formatMoney(0, currency), sub: `${summary.refundCount} refund${summary.refundCount === 1 ? "" : "s"}`, tone: "text-success" },
    { label: "Net spend", value: formatMoney(summary.net, currency), sub: "Spend − refunds" },
  ];
  return (
    <dl className="grid grid-cols-3 divide-x divide-border rounded-xl border border-border bg-card">
      {items.map((i) => (
        <div key={i.label} className="min-w-0 px-3 py-3 sm:px-5">
          <dt className="text-xs text-muted-foreground">{i.label}</dt>
          <dd className={`truncate text-base font-semibold tabular sm:text-lg ${summary.refunds && i.tone ? i.tone : ""}`}>{i.value}</dd>
          <dd className="truncate text-[11px] text-subtle-foreground">{i.sub}</dd>
        </div>
      ))}
    </dl>
  );
}
