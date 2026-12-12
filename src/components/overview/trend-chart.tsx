"use client";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import type { OverviewData } from "@/lib/analytics/overview";

type Point = OverviewData["sixMonthTrend"][number];

function ChartTooltip({ active, payload, currency }: { active?: boolean; payload?: { payload: Point }[]; currency: CurrencyCode }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  return (
    <div className="min-w-44 rounded-lg border border-border bg-popover px-3 py-2.5 text-xs shadow-xl">
      <p className="mb-1.5 font-medium text-foreground">
        {p.label} {p.month.slice(0, 4)}
        {p.partial && <span className="ml-1.5 font-normal text-muted-foreground">· so far</span>}
      </p>
      <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular">
        <span className="text-muted-foreground">Net spend</span>
        <span className="text-right font-medium text-foreground">{formatMoney(p.net, currency)}</span>
        <span className="text-muted-foreground">Spent</span>
        <span className="text-right">{formatMoney(p.gross, currency)}</span>
        <span className="text-muted-foreground">Refunds</span>
        <span className="text-right">{p.refunds ? `−${formatMoney(p.refunds, currency)}` : "—"}</span>
      </div>
    </div>
  );
}

export function TrendChart({ data, currency }: { data: Point[]; currency: CurrencyCode }) {
  const complete = data.filter((d) => !d.partial && d.net > 0);
  const average = complete.length >= 2 ? Math.round(complete.reduce((s, d) => s + d.net, 0) / complete.length) : null;
  const compact = (v: number) => formatMoney(v, currency, { compact: true });

  return (
    <div className="h-64 w-full flex-1 lg:min-h-72" role="img" aria-label={`Net spending for the last six months: ${data.map((d) => `${d.label} ${formatMoney(d.net, currency)}${d.partial ? " so far" : ""}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 24, right: average !== null ? 72 : 8, bottom: 0, left: 0 }} barCategoryGap="30%">
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--chart-axis)" }} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} dy={6} />
          <YAxis
            width={56}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
            tickFormatter={(v: number) => (v === 0 ? "₹0" : compact(v))}
            tickCount={4}
            className="tabular"
          />
          <Tooltip cursor={{ fill: "var(--accent)", stroke: "none", radius: 6 }} content={<ChartTooltip currency={currency} />} />
          {average !== null && (
            <ReferenceLine
              y={average}
              stroke="var(--muted-foreground)"
              strokeWidth={1.5}
              strokeDasharray="6 4"
              label={{ value: `Avg ${compact(average)}`, position: "right", fill: "var(--muted-foreground)", fontSize: 11, dx: 6 }}
            />
          )}
          <Bar dataKey="net" maxBarSize={24} radius={[4, 4, 0, 0]}>
            {data.map((d) => (
              <Cell key={d.month} fill={d.partial ? "var(--chart-1-soft)" : "var(--chart-1)"} />
            ))}
            <LabelList
              dataKey="net"
              position="top"
              offset={8}
              content={({ x, y, width, value, index }) => {
                const p = data[index as number];
                if (!p?.partial) return null;
                return (
                  <text x={Number(x) + Number(width) / 2} y={Number(y) - 8} textAnchor="middle" fontSize={11} fill="var(--muted-foreground)">
                    {compact(Number(value))} so far
                  </text>
                );
              }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
