"use client";
import { CalendarRangeIcon, LoaderCircleIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { COMPARE_MODES, type CompareMode } from "@/lib/analytics/compare";
import { cn } from "@/lib/utils";

const SHORT: Record<CompareMode, string> = { week: "This week", month: "This month", last_week: "Last week", last_month: "Last month", custom: "Custom" };

export function CompareControls() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const mode = (params.get("mode") as CompareMode | null) ?? "month";
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ a_from: params.get("a_from") ?? "", a_to: params.get("a_to") ?? "", b_from: params.get("b_from") ?? "", b_to: params.get("b_to") ?? "" });
  const go = (qs: URLSearchParams) => start(() => router.replace(`${pathname}?${qs.toString()}`, { scroll: false }));

  return (
    <div className="flex min-w-0 max-w-full items-center gap-2">
      {pending && <LoaderCircleIcon aria-label="Updating" className="size-4 animate-spin text-muted-foreground" />}
      <div role="radiogroup" aria-label="Comparison" className="flex max-w-full overflow-x-auto rounded-lg border border-border bg-card p-0.5">
        {COMPARE_MODES.filter((m) => m.value !== "custom").map((m) => (
          <button key={m.value} role="radio" aria-checked={mode === m.value} title={m.label}
            onClick={() => go(new URLSearchParams(m.value === "month" ? {} : { mode: m.value }))}
            className={cn("h-7 whitespace-nowrap rounded-md px-2.5 text-[13px] transition-colors", mode === m.value ? "bg-accent font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
            {SHORT[m.value]}
          </button>
        ))}
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button role="radio" aria-checked={mode === "custom"}
              className={cn("flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] transition-colors", mode === "custom" ? "bg-accent font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              <CalendarRangeIcon className="size-3.5" /> Custom
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-80">
            <form className="flex flex-col gap-3" onSubmit={(e) => {
              e.preventDefault();
              if (!f.a_from || !f.a_to) return;
              const qs = new URLSearchParams({ mode: "custom", a_from: f.a_from, a_to: f.a_to });
              if (f.b_from && f.b_to) { qs.set("b_from", f.b_from); qs.set("b_to", f.b_to); }
              setOpen(false);
              go(qs);
            }}>
              <p className="text-sm font-medium">Compare two date ranges</p>
              <fieldset className="grid grid-cols-2 gap-2">
                <legend className="mb-1 text-xs text-muted-foreground">Range A</legend>
                <div className="grid gap-1"><Label htmlFor="a_from" className="text-xs">From</Label><Input id="a_from" type="date" value={f.a_from} onChange={(e) => setF({ ...f, a_from: e.target.value })} required /></div>
                <div className="grid gap-1"><Label htmlFor="a_to" className="text-xs">To</Label><Input id="a_to" type="date" value={f.a_to} onChange={(e) => setF({ ...f, a_to: e.target.value })} required /></div>
              </fieldset>
              <fieldset className="grid grid-cols-2 gap-2">
                <legend className="mb-1 text-xs text-muted-foreground">Range B (optional: defaults to the period just before A)</legend>
                <div className="grid gap-1"><Label htmlFor="b_from" className="text-xs">From</Label><Input id="b_from" type="date" value={f.b_from} onChange={(e) => setF({ ...f, b_from: e.target.value })} /></div>
                <div className="grid gap-1"><Label htmlFor="b_to" className="text-xs">To</Label><Input id="b_to" type="date" value={f.b_to} onChange={(e) => setF({ ...f, b_to: e.target.value })} /></div>
              </fieldset>
              <Button type="submit" size="sm">Compare</Button>
            </form>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}
