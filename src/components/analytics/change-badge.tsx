import { ArrowDownRightIcon, ArrowUpRightIcon, MinusIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";

/** Spending change: more spend = danger, less = success; always icon + words. */
export function ChangeBadge({ percent, difference, noBaseline = "New", className, suffix = "" }: {
  percent: number | null; difference: number; noBaseline?: string; className?: string; suffix?: string;
}) {
  if (percent === null) {
    if (difference > 0) return <Badge variant="neutral" className={className}>{noBaseline}</Badge>;
    if (difference < 0) return <Badge variant="success" className={className}><ArrowDownRightIcon /> Stopped</Badge>;
    return <Badge variant="neutral" className={className}><MinusIcon /> No change</Badge>;
  }
  if (Math.abs(percent) < 0.5) return <Badge variant="neutral" className={className}><MinusIcon /> No change</Badge>;
  const p = `${Math.abs(percent) >= 100 ? Math.round(Math.abs(percent)) : Math.abs(percent).toFixed(1)}%`;
  return percent > 0
    ? <Badge variant="danger" className={className}><ArrowUpRightIcon /> {p} more{suffix}</Badge>
    : <Badge variant="success" className={className}><ArrowDownRightIcon /> {p} less{suffix}</Badge>;
}
