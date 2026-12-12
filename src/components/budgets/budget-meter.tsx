import { CircleAlertIcon, CircleCheckIcon, TriangleAlertIcon } from "lucide-react";
import type { BudgetLevel } from "@/lib/budgets/budgets";
import { cn } from "@/lib/utils";

export const LEVEL: Record<BudgetLevel, { label: string; icon: typeof CircleCheckIcon; text: string; fill: string }> = {
  ok: { label: "On track", icon: CircleCheckIcon, text: "text-success", fill: "bg-chart-1" },
  "70": { label: "70% used", icon: CircleAlertIcon, text: "text-warning", fill: "bg-warning" },
  "85": { label: "85% used", icon: TriangleAlertIcon, text: "text-warning", fill: "bg-warning" },
  "100": { label: "Over budget", icon: TriangleAlertIcon, text: "text-danger", fill: "bg-danger" },
};

export function LevelLabel({ level, className }: { level: BudgetLevel; className?: string }) {
  const L = LEVEL[level];
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", L.text, className)}>
      <L.icon className="size-3.5" aria-hidden /> {L.label}
    </span>
  );
}

/**
 * Utilisation bar with threshold ticks and an optional "even pace" marker (where spend would be today
 * if spread evenly over the month).
 */
export function BudgetMeter({ utilisation, level, thresholds, pace, label }: {
  utilisation: number; level: BudgetLevel; thresholds: number[]; pace?: number | null; label: string;
}) {
  const pct = Math.round(utilisation * 100);
  return (
    <div className="relative" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct)} aria-label={`${label}: ${pct}% used`}>
      <div className="h-2 overflow-hidden rounded-full bg-chart-1-soft/50">
        <div className={cn("h-full rounded-full transition-[width] duration-700 ease-out", LEVEL[level].fill)} style={{ width: `${Math.min(100, utilisation * 100)}%` }} />
      </div>
      {thresholds.filter((t) => t < 100).map((t) => (
        <span key={t} aria-hidden className="absolute -top-1 h-4 w-px bg-border" style={{ left: `${t}%` }} />
      ))}
      {pace != null && pace > 0 && pace < 1 && (
        <span aria-hidden title="Even pace for today" className="absolute -top-1.5 size-0 -translate-x-1/2 border-x-[5px] border-t-[6px] border-x-transparent border-t-muted-foreground" style={{ left: `${pace * 100}%` }} />
      )}
    </div>
  );
}
