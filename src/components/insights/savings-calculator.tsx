"use client";
import { Calculator } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { potentialSavings, type Reduction, type SavingsBaseline } from "@/lib/insights/savings";
import { formatMoney, type CurrencyCode } from "@/lib/money";
import { cn } from "@/lib/utils";

/**
 * Potential-savings calculator. Every figure comes from `potentialSavings` (pure, tested) applied to
 * the user's own baseline. Labelled potential throughout; nothing here records a saving.
 */
export function SavingsCalculator({ baselines, currency, baselineLabel }: { baselines: SavingsBaseline[]; currency: CurrencyCode; baselineLabel: string | null }) {
  const id = useId();
  const [key, setKey] = useState(baselines[0]?.key ?? "");
  const [mode, setMode] = useState<Reduction["mode"]>("percent");
  const [percent, setPercent] = useState(20);
  const [fewer, setFewer] = useState(1);
  const b = baselines.find((x) => x.key === key) ?? baselines[0];
  const money = (v: number) => formatMoney(v, currency, { decimals: false });
  const result = useMemo(() => (b ? potentialSavings(b, mode === "percent" ? { mode, percent } : { mode, fewerPerWeek: fewer }) : null), [b, mode, percent, fewer]);

  if (!b || !result) {
    return (
      <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <Calculator className="size-4" /> The calculator needs at least one complete month of spending in a discretionary category or at a merchant.
      </p>
    );
  }
  const perWeek = (b.ordersPerMonth * 12) / 52;
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="grid gap-4">
        <Field id={`${id}-b`} label="Spending to reduce">
          <NativeSelect id={`${id}-b`} value={b.key} onChange={(e) => setKey(e.target.value)}>
            <optgroup label="Categories">{baselines.filter((x) => x.kind === "category").map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</optgroup>
            <optgroup label="Merchants">{baselines.filter((x) => x.kind === "merchant").map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</optgroup>
          </NativeSelect>
        </Field>
        <div className="grid grid-cols-3 gap-2 text-xs">
          {[["Monthly average", money(b.monthlyAverage)], ["Average order", money(b.averageOrder)], ["Orders / week", perWeek.toFixed(1)]].map(([l, v]) => (
            <div key={l} className="rounded-lg border border-border bg-muted/40 px-3 py-2">
              <p className="text-muted-foreground">{l}</p><p className="mt-0.5 text-sm font-medium tabular">{v}</p>
            </div>
          ))}
        </div>
        <div role="radiogroup" aria-label="Reduction type" className="inline-flex w-fit rounded-lg border border-border bg-card p-0.5">
          {([["percent", "Spend less"], ["orders", "Order less often"]] as const).map(([m, l]) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}
              className={cn("rounded-md px-3 py-1 text-[13px] transition-colors", mode === m ? "bg-accent font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>{l}</button>
          ))}
        </div>
        {mode === "percent" ? (
          <Field id={`${id}-p`} label={`Reduce by ${percent}%`}>
            <input id={`${id}-p`} type="range" min={5} max={100} step={5} value={percent} onChange={(e) => setPercent(Number(e.target.value))} className="w-full accent-primary" />
          </Field>
        ) : (
          <Field id={`${id}-o`} label="Fewer orders per week" hint={`You average ${perWeek.toFixed(1)} a week.`}>
            <Input id={`${id}-o`} type="number" min={0} max={50} step={0.5} value={fewer} onChange={(e) => setFewer(Math.max(0, Number(e.target.value) || 0))} className="w-32" />
          </Field>
        )}
      </div>
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-muted/30 p-5">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Potential saving</p>
          <p className="mt-2 text-[30px] font-semibold leading-none tracking-tight tabular" aria-live="polite">{money(result.monthly)}<span className="text-base font-normal text-muted-foreground"> / month</span></p>
          <p className="mt-1.5 text-sm text-muted-foreground tabular">≈ {money(result.yearly)} a year</p>
        </div>
        <p className="text-xs text-muted-foreground">
          Potential, not actual: what you could save if you kept this change up, based on your average{baselineLabel ? ` for ${baselineLabel}` : ""} ({b.months} complete month{b.months === 1 ? "" : "s"}). Nothing is counted as saved until your spending actually drops.
        </p>
      </div>
    </div>
  );
}
