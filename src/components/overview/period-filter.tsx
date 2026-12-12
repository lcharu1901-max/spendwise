"use client";
import { CalendarRangeIcon, LoaderCircleIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PERIOD_OPTIONS, type PeriodValue } from "@/lib/analytics/filters";
import { cn } from "@/lib/utils";

export function PeriodFilter() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const current = (params.get("period") as PeriodValue | null) ?? "this_month";
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(params.get("from") ?? "");
  const [to, setTo] = useState(params.get("to") ?? "");

  function go(next: URLSearchParams) {
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }));
  }

  function select(value: PeriodValue) {
    if (value === "custom") return setOpen(true);
    const next = new URLSearchParams(params);
    next.delete("from");
    next.delete("to");
    if (value === "this_month") next.delete("period"); else next.set("period", value);
    go(next);
  }

  function applyCustom(e: React.FormEvent) {
    e.preventDefault();
    if (!from || !to) return;
    const next = new URLSearchParams(params);
    next.set("period", "custom");
    next.set("from", from <= to ? from : to);
    next.set("to", from <= to ? to : from);
    setOpen(false);
    go(next);
  }

  return (
    <div className="flex min-w-0 max-w-full items-center gap-2">
      {pending && <LoaderCircleIcon aria-label="Updating" className="size-4 animate-spin text-muted-foreground" />}
      <div role="radiogroup" aria-label="Date range" className="flex max-w-full overflow-x-auto rounded-lg border border-border bg-card p-0.5">
        {PERIOD_OPTIONS.filter((o) => o.value !== "custom").map((o) => (
          <button
            key={o.value}
            role="radio"
            aria-checked={current === o.value}
            onClick={() => select(o.value)}
            className={cn(
              "h-7 whitespace-nowrap rounded-md px-2.5 text-[13px] transition-colors",
              current === o.value ? "bg-accent font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        ))}
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              role="radio"
              aria-checked={current === "custom"}
              className={cn(
                "flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] transition-colors",
                current === "custom" ? "bg-accent font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <CalendarRangeIcon className="size-3.5" /> Custom
            </button>
          </PopoverTrigger>
          <PopoverContent>
            <form onSubmit={applyCustom} className="flex flex-col gap-3">
              <p className="text-sm font-medium">Custom range</p>
              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="from">From</Label>
                  <Input id="from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} required />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="to">To</Label>
                  <Input id="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} required />
                </div>
              </div>
              <Button type="submit" size="sm" disabled={!from || !to}>Apply</Button>
            </form>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}
