"use client";
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney, type CurrencyCode } from "@/lib/money";

export interface HistoryPoint { month: string; net: number; budget: number | null; isPartial: boolean; isFuture: boolean }

const mLabel = (iso: string, long = false) =>
  new Intl.DateTimeFormat("en-IN", { month: long ? "long" : "short", ...(long ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

function Tip({ active, payload, currency }: { active?: boolean; payload?: { payload: HistoryPoint }[]; currency: CurrencyCode }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  const used = p.budget ? Math.round((p.net / p.budget) * 100) : null;
  return (
    <div className="min-w-44 rounded-lg border border-border bg-popover px-3 py-2.5 text-xs shadow-xl">
      <p className="mb-1.5 font-medium text-foreground">{mLabel(p.month, true)}{p.isPartial && <span className="font-normal text-muted-foreground"> · so far</span>}</p>
      <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular">
        <span className="text-muted-foreground">Net spend</span><span className="text-right font-medium text-foreground">{formatMoney(p.net, currency, { decimals: false })}</span>
        <span className="text-muted-foreground">Budget</span><span className="text-right">{p.budget ? formatMoney(p.budget, currency, { decimals: false }) : "None"}</span>
        {used !== null && <><span className="text-muted-foreground">Used</span><span className="text-right">{used}%</span></>}
      </div>
    </div>
  );
}

/** Six months of net spend (bars, one hue; current month soft) against the overall budget (dashed step line). */
export function BudgetHistoryChart({ data, currency }: { data: HistoryPoint[]; currency: CurrencyCode }) {
  const rows = data.filter((d) => !d.isFuture).map((d) => ({ ...d, label: mLabel(d.month) }));
  const compact = (v: number) => formatMoney(v, currency, { compact: true });
  return (
    <div className="h-[240px] w-full" role="img"
      aria-label={`Net spend vs budget by month: ${rows.map((d) => `${d.label} ${formatMoney(d.net, currency, { decimals: false })}${d.budget ? ` of ${formatMoney(d.budget, currency, { decimals: false })}` : ""}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 16, right: 8, bottom: 0, left: 0 }} barCategoryGap="30%">
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--chart-axis)" }} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} dy={6} />
          <YAxis width={56} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} tickFormatter={(v: number) => (v === 0 ? "₹0" : compact(v))} tickCount={4} />
          <Tooltip cursor={{ fill: "var(--accent)", stroke: "none", radius: 6 }} content={<Tip currency={currency} />} />
          <Bar dataKey="net" maxBarSize={24} radius={[4, 4, 0, 0]}>
            {rows.map((d) => <Cell key={d.month} fill={d.isPartial ? "var(--chart-1-soft)" : "var(--chart-1)"} />)}
          </Bar>
          <Line dataKey="budget" type="stepAfter" stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="6 4" dot={false} connectNulls={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
