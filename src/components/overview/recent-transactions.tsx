import { CategoryIcon } from "@/components/category-icon";
import { Badge } from "@/components/ui/badge";
import type { OverviewData } from "@/lib/analytics/overview";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";

export function RecentTransactions({ rows, currency, timezone }: { rows: OverviewData["recent"]; currency: CurrencyCode; timezone: string }) {
  const date = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: timezone });
  return (
    <ul className="divide-y divide-border">
      {rows.map((t) => {
        const credit = t.kind !== "expense";
        const notCounted = t.status !== "completed" || t.isExcluded;
        return (
          <li key={t.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
            <CategoryIcon icon={t.categoryIcon} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-medium">{t.merchant ?? t.description}</p>
              <p className="truncate text-xs text-muted-foreground">
                {[t.category ?? "Uncategorised", t.paymentMethod, date.format(new Date(t.occurredAt))].filter(Boolean).join(" · ")}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <span className={cn("text-[13.5px] font-medium tabular", credit && "text-success", notCounted && "text-muted-foreground line-through decoration-1")}>
                {credit ? "+" : ""}{formatMoney(t.amountPaise, currency)}
              </span>
              {t.kind === "refund" && <Badge variant="success">Refund</Badge>}
              {t.kind === "reversal" && <Badge variant="success">Reversal</Badge>}
              {t.status === "pending" && <Badge variant="warning">Pending</Badge>}
              {t.status === "failed" && <Badge variant="neutral">Failed</Badge>}
              {t.status === "cancelled" && <Badge variant="neutral">Cancelled</Badge>}
              {t.isExcluded && t.status === "completed" && <Badge variant="neutral">Excluded</Badge>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
