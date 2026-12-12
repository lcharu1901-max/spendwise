import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function EmptyState({ icon: Icon, title, children, action, className }: {
  icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode; className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-3 px-6 py-10 text-center", className)}>
      <span className="grid size-10 place-items-center rounded-xl border border-border bg-muted/60 text-muted-foreground">
        <Icon className="size-[18px]" />
      </span>
      <div className="max-w-sm">
        <p className="text-sm font-medium">{title}</p>
        {children && <p className="mt-1 text-[13px] text-muted-foreground">{children}</p>}
      </div>
      {action}
    </div>
  );
}
