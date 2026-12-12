"use client";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { WeekdayPoint } from "@/lib/analytics/periodic";
import { formatMoney, type CurrencyCode } from "@/lib/money";

export function WeekdayChart({ data, currency, weeks }: { data: WeekdayPoint[]; currency: CurrencyCode; weeks: number }) {
  const avg = Math.round(data.reduce((s, d) => s + d.average, 0) / 7);
  const compact = (v: number) => formatMoney(v, currency, { compact: true });
  return (
    <div className="h-56 w-full" role="img" aria-label={`Average spend by weekday over ${weeks} weeks: ${data.map((d) => `${d.label} ${formatMoney(d.average, currency)}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 16, right: 72, bottom: 0, left: 0 }} barCategoryGap="30%">
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--chart-axis)" }} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} dy={6} />
          <YAxis width={56} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} tickFormatter={(v: number) => (v === 0 ? "₹0" : compact(v))} tickCount={4} />
          <Tooltip cursor={{ fill: "var(--accent)", stroke: "none", radius: 6 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0]!.payload as WeekdayPoint;
              return (
                <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-xl tabular">
                  <p className="font-medium">{p.label}</p>
                  <p className="text-muted-foreground">Average {formatMoney(p.average, currency, { decimals: false })} · total {formatMoney(p.total, currency, { decimals: false })} over {weeks} weeks</p>
                </div>
              );
            }} />
          {avg > 0 && <ReferenceLine y={avg} stroke="var(--muted-foreground)" strokeWidth={1.5} strokeDasharray="6 4"
            label={{ value: `Avg ${compact(avg)}`, position: "right", fill: "var(--muted-foreground)", fontSize: 11, dx: 6 }} />}
          <Bar dataKey="average" fill="var(--chart-1)" maxBarSize={24} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
