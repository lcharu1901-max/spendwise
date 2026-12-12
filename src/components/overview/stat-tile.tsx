import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";

export function StatTile({ label, value, delta, footnote, badge }: {
  label: string; value: string; delta?: ReactNode; footnote?: ReactNode; badge?: ReactNode;
}) {
  return (
    <Card className="flex flex-col gap-3 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] text-muted-foreground">{label}</p>
        {badge}
      </div>
      <p className="text-[22px] font-semibold sm:text-[26px] leading-none tracking-tight">{value}</p>
      {(delta || footnote) && (
        <div className="flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {delta}
          {footnote && <span>{footnote}</span>}
        </div>
      )}
    </Card>
  );
}
