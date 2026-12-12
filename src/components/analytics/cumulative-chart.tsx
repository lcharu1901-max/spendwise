"use client";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CumulativePoint } from "@/lib/analytics/compare";
import { formatMoney, type CurrencyCode } from "@/lib/money";

const fmtDate = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`)) : "—");

/** Running net spend by day of period: current solid (primary), comparison dashed (muted). */
export function CumulativeChart({ data, currency, currentLabel, previousLabel }: {
  data: CumulativePoint[]; currency: CurrencyCode; currentLabel: string; previousLabel: string;
}) {
  const compact = (v: number) => formatMoney(v, currency, { compact: true });
  return (
    <div className="h-72 w-full" role="img" aria-label={`Running total: ${currentLabel} vs ${previousLabel}`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="day" tickLine={false} axisLine={{ stroke: "var(--chart-axis)" }} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} dy={6}
            tickFormatter={(d: number) => `Day ${d}`} interval="preserveStartEnd" minTickGap={24} />
          <YAxis width={56} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} tickFormatter={(v: number) => (v === 0 ? "₹0" : compact(v))} tickCount={4} />
          <Tooltip cursor={{ stroke: "var(--chart-axis)" }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0]!.payload as CumulativePoint;
              return (
                <div className="min-w-52 rounded-lg border border-border bg-popover px-3 py-2.5 text-xs shadow-xl">
                  <p className="mb-1.5 font-medium">Day {p.day}</p>
                  <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular">
                    <span className="text-muted-foreground">{currentLabel} · {fmtDate(p.currentDate)}</span>
                    <span className="text-right font-medium">{p.current === null ? "—" : formatMoney(p.current, currency, { decimals: false })}</span>
                    <span className="text-muted-foreground">{previousLabel} · {fmtDate(p.previousDate)}</span>
                    <span className="text-right">{p.previous === null ? "—" : formatMoney(p.previous, currency, { decimals: false })}</span>
                  </div>
                </div>
              );
            }} />
          <Legend verticalAlign="top" align="right" height={28} iconType="plainline" wrapperStyle={{ fontSize: 12, color: "var(--muted-foreground)" }} />
          <Line name={previousLabel} dataKey="previous" stroke="var(--muted-foreground)" strokeWidth={1.75} strokeDasharray="5 4" dot={false} connectNulls={false} isAnimationActive={false} />
          <Line name={currentLabel} dataKey="current" stroke="var(--chart-1)" strokeWidth={2.25} dot={false} connectNulls={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
