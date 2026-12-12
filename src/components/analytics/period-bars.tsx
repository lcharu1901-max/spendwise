"use client";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { PeriodPoint } from "@/lib/analytics/periodic";
import { formatMoney, type CurrencyCode } from "@/lib/money";

type Metric = "net" | "dailyAverage";
const label = (iso: string, granularity: "week" | "month") => {
  const d = new Date(`${iso}T00:00:00Z`);
  return granularity === "month"
    ? new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" }).format(d)
    : new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(d);
};

function Tip({ active, payload, currency, granularity }: { active?: boolean; payload?: { payload: PeriodPoint }[]; currency: CurrencyCode; granularity: "week" | "month" }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  const range = granularity === "month"
    ? new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${p.start}T00:00:00Z`))
    : `${label(p.start, "week")} – ${label(p.end, "week")}`;
  return (
    <div className="min-w-48 rounded-lg border border-border bg-popover px-3 py-2.5 text-xs shadow-xl">
      <p className="mb-1.5 font-medium text-foreground">{range}{p.isPartial && <span className="ml-1.5 font-normal text-muted-foreground">· {p.elapsedDays} of {p.days} days so far</span>}</p>
      <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular">
        <span className="text-muted-foreground">Net spend</span><span className="text-right font-medium text-foreground">{formatMoney(p.net, currency)}</span>
        <span className="text-muted-foreground">Spent</span><span className="text-right">{formatMoney(p.gross, currency)}</span>
        <span className="text-muted-foreground">Refunds</span><span className="text-right">{p.refunds ? `−${formatMoney(p.refunds, currency)}` : "—"}</span>
        <span className="text-muted-foreground">Per day</span><span className="text-right">{formatMoney(p.dailyAverage, currency, { decimals: false })}</span>
        <span className="text-muted-foreground">Expenses</span><span className="text-right">{p.expenseCount}</span>
      </div>
    </div>
  );
}

/** Period bars: one hue; the current (partial) period in the soft tint, labelled "so far". */
export function PeriodBars({ data, currency, granularity, metric = "net", height = 260 }: {
  data: PeriodPoint[]; currency: CurrencyCode; granularity: "week" | "month"; metric?: Metric; height?: number;
}) {
  const complete = data.filter((d) => !d.isPartial && d[metric] > 0);
  const average = complete.length >= 2 ? Math.round(complete.reduce((s, d) => s + d[metric], 0) / complete.length) : null;
  const compact = (v: number) => formatMoney(v, currency, { compact: true });
  const rows = data.map((d) => ({ ...d, label: label(d.start, granularity) }));
  return (
    <div style={{ height }} className="w-full" role="img"
      aria-label={`${metric === "net" ? "Net spend" : "Average spend per day"} by ${granularity}: ${rows.map((d) => `${d.label} ${formatMoney(d[metric], currency)}${d.isPartial ? " so far" : ""}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 24, right: average !== null ? 72 : 8, bottom: 0, left: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--chart-axis)" }} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} dy={6} interval="preserveStartEnd" minTickGap={8} />
          <YAxis width={56} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} tickFormatter={(v: number) => (v === 0 ? "₹0" : compact(v))} tickCount={4} />
          <Tooltip cursor={{ fill: "var(--accent)", stroke: "none", radius: 6 }} content={<Tip currency={currency} granularity={granularity} />} />
          {average !== null && (
            <ReferenceLine y={average} stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="6 4"
              label={{ value: `Avg ${compact(average)}`, position: "right", fill: "var(--muted-foreground)", fontSize: 11, dx: 6 }} />
          )}
          <Bar dataKey={metric} maxBarSize={24} radius={[4, 4, 0, 0]}>
            {rows.map((d) => <Cell key={d.start} fill={d.isPartial ? "var(--chart-1-soft)" : "var(--chart-1)"} />)}
            <LabelList dataKey={metric} position="top" offset={8}
              content={({ x, y, width, value, index }) => {
                const p = rows[index as number];
                if (!p?.isPartial) return null;
                return <text x={Number(x) + Number(width) / 2} y={Number(y) - 8} textAnchor="middle" fontSize={11} fill="var(--muted-foreground)">{compact(Number(value))} so far</text>;
              }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
