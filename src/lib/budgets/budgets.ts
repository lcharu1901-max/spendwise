/**
 * Budget rules (pure). Mirrors `effective_budgets` / `refresh_budget_alerts_for` in
 * supabase/migrations/20261212000004_budgets_alerts.sql — keep the two in step.
 *
 * - `month` is the first local day of a month (YYYY-MM-01). category null = overall budget.
 * - A row applies to its own month; a recurring row also applies to later months until a later
 *   row for the same category overrides it. An inactive row is a "stopped from this month" marker.
 * - Spending counted against a budget is NET spend (refunds deducted), counted rows only.
 */
import type { Paise } from "@/lib/money";

export const DEFAULT_THRESHOLDS = [70, 85, 100] as const;

export interface BudgetRow {
  id: string;
  month: string; // YYYY-MM-01
  categoryId: string | null;
  amountPaise: Paise;
  isRecurring: boolean;
  active: boolean;
  thresholds: number[];
}

export interface EffectiveBudget extends BudgetRow {
  /** True when the row was set for an earlier month and carried forward. */
  inherited: boolean;
}

export function effectiveBudgets(rows: readonly BudgetRow[], month: string): EffectiveBudget[] {
  const byKey = new Map<string, BudgetRow>();
  for (const r of rows) {
    if (r.month > month || (r.month !== month && !r.isRecurring)) continue;
    const key = r.categoryId ?? "";
    const cur = byKey.get(key);
    if (!cur || r.month > cur.month) byKey.set(key, r);
  }
  return [...byKey.values()].filter((r) => r.active).map((r) => ({ ...r, inherited: r.month !== month }));
}

export type BudgetLevel = "ok" | "70" | "85" | "100";

export interface BudgetStatus {
  amount: Paise;
  spent: Paise;
  remaining: Paise; // ≥ 0
  over: Paise;      // ≥ 0
  utilisation: number; // spent / amount
  level: BudgetLevel;
  /** Highest configured threshold reached (percent), or null. */
  crossed: number | null;
  /** Expected spend by now if spending were spread evenly; null for months not in progress. */
  expectedByNow: Paise | null;
  /** Remaining budget per remaining day including today; null for months not in progress. */
  dailyAllowance: Paise | null;
  daysRemaining: number | null;
}

export function levelFor(utilisation: number): BudgetLevel {
  return utilisation >= 1 ? "100" : utilisation >= 0.85 ? "85" : utilisation >= 0.7 ? "70" : "ok";
}

/**
 * @param days local days in the month; @param elapsedDays local days touched so far (today counts);
 *        pass elapsedDays = days for a complete month and 0 for a future one.
 */
export function budgetStatus(amount: Paise, spent: Paise, thresholds: readonly number[], days: number, elapsedDays: number): BudgetStatus {
  const utilisation = amount > 0 ? spent / amount : 0;
  const pct = utilisation * 100;
  const reached = thresholds.filter((t) => t <= pct + 1e-9);
  const inProgress = elapsedDays > 0 && elapsedDays < days;
  const daysRemaining = inProgress ? days - elapsedDays + 1 : null;
  const remaining = Math.max(0, amount - spent);
  return {
    amount, spent, remaining,
    over: Math.max(0, spent - amount),
    utilisation,
    level: levelFor(utilisation),
    crossed: reached.length ? Math.max(...reached) : null,
    expectedByNow: inProgress ? Math.round((amount * elapsedDays) / days) : null,
    dailyAllowance: daysRemaining ? Math.floor(remaining / daysRemaining) : null,
    daysRemaining,
  };
}

/** Suggested monthly amount from recent complete months: their average, rounded up to ₹100. */
export function suggestBudget(monthlyNets: readonly Paise[]): Paise | null {
  const vals = monthlyNets.filter((v) => v > 0);
  if (!vals.length) return null;
  const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
  return Math.ceil(avg / 10000) * 10000;
}

/** `YYYY-MM` → `YYYY-MM-01`, validated; null when malformed. */
export function monthParam(v: string | undefined | null): string | null {
  if (!v || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) return null;
  return `${v}-01`;
}
