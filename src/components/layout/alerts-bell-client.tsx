"use client";
import { Bell, BellRing, CheckCheck, CircleAlert, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useOptimistic, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";
import { markAlertRead, markAllAlertsRead } from "@/server/actions/alerts";
import type { AlertItem } from "@/server/alerts";

const ICON = { critical: TriangleAlert, warning: CircleAlert, info: BellRing } as const;
const TONE = { critical: "text-danger", warning: "text-warning", info: "text-muted-foreground" } as const;

function detail(a: AlertItem, currency: CurrencyCode): string | null {
  const p = a.payload;
  if (a.kind === "budget_threshold" && typeof p.spent_paise === "number" && typeof p.budget_paise === "number") {
    return `${formatMoney(p.spent_paise, currency, { decimals: false })} of ${formatMoney(p.budget_paise, currency, { decimals: false })} spent`;
  }
  return a.body;
}
function hrefFor(a: AlertItem): string {
  if (a.kind === "budget_threshold" && typeof a.payload.month === "string") return `/budgets?month=${a.payload.month}`;
  if (a.kind === "review_pending") return "/transactions/review";
  if (a.kind === "gmail_sync_failed") return "/settings?tab=gmail";
  return "/";
}

export function AlertsBellClient({ items, unread, currency, timezone }: { items: AlertItem[]; unread: number; currency: CurrencyCode; timezone: string }) {
  const [, start] = useTransition();
  const [state, setState] = useOptimistic({ items, unread }, (s, action: { id?: string }) =>
    action.id
      ? { items: s.items.map((a) => (a.id === action.id ? { ...a, read_at: a.read_at ?? "now" } : a)), unread: Math.max(0, s.unread - (s.items.find((a) => a.id === action.id && !a.read_at) ? 1 : 0)) }
      : { items: s.items.map((a) => ({ ...a, read_at: a.read_at ?? "now" })), unread: 0 });
  const when = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: timezone }).format(new Date(iso));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="relative" aria-label={state.unread ? `Alerts, ${state.unread} unread` : "Alerts"}>
          <Bell />
          {state.unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-none text-white tabular">
              {state.unread > 9 ? "9+" : state.unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(22rem,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
          <p className="text-sm font-medium">Alerts</p>
          {state.unread > 0 && (
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => start(async () => { setState({}); await markAllAlertsRead(); })}>
              <CheckCheck /> Mark all read
            </Button>
          )}
        </div>
        {state.items.length === 0 ? (
          <p className="px-4 py-8 text-center text-[13px] text-muted-foreground">No alerts yet. Budget alerts appear here at 70%, 85% and 100%.</p>
        ) : (
          <ul className="max-h-[22rem] divide-y divide-border overflow-y-auto">
            {state.items.map((a) => {
              const I = ICON[a.severity];
              return (
                <li key={a.id}>
                  <Link href={hrefFor(a)} onClick={() => !a.read_at && start(async () => { setState({ id: a.id }); await markAlertRead(a.id); })}
                    className={cn("flex gap-3 px-4 py-3 transition-colors hover:bg-accent", !a.read_at && "bg-primary-soft/40")}>
                    <I className={cn("mt-0.5 size-4 shrink-0", TONE[a.severity])} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-[13px]", !a.read_at && "font-medium")}>{a.title}</span>
                      {detail(a, currency) && <span className="block text-xs text-muted-foreground tabular">{detail(a, currency)}</span>}
                      <span className="mt-0.5 block text-[11px] text-subtle-foreground">{when(a.created_at)}</span>
                    </span>
                    {!a.read_at && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
