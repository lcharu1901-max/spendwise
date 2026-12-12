import { ArrowDownRightIcon, ArrowUpRightIcon, MinusIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { PeriodComparison } from "@/lib/analytics/summary";

/**
 * Spending delta. For expenses an increase is unfavourable (danger) and a decrease is
 * favourable (success). Always icon + words, never colour alone.
 */
export function SpendDelta({ comparison, className }: { comparison: PeriodComparison; className?: string }) {
  const { percent, direction, current } = comparison;
  if (percent === null) {
    if (current.net > 0) return <Badge variant="neutral" className={className}>No spend in comparison period</Badge>;
    return <Badge variant="neutral" className={className}><MinusIcon /> No change</Badge>;
  }
  if (direction === "unchanged" || Math.abs(percent) < 0.05) {
    return <Badge variant="neutral" className={className}><MinusIcon /> No change</Badge>;
  }
  const pct = `${Math.abs(percent) >= 100 ? Math.round(Math.abs(percent)) : Math.abs(percent).toFixed(1)}%`;
  return direction === "increase" ? (
    <Badge variant="danger" className={className}><ArrowUpRightIcon /> {pct} more</Badge>
  ) : (
    <Badge variant="success" className={className}><ArrowDownRightIcon /> {pct} less</Badge>
  );
}
