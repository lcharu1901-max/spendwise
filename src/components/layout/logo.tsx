import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <span
        aria-hidden
        className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]"
      >
        <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 11.5 6.5 8l2.25 2.25L13 5" />
          <path d="M9.5 5H13v3.5" />
        </svg>
      </span>
      <span className="text-[15px] font-semibold tracking-tight">SpendWise</span>
    </div>
  );
}
