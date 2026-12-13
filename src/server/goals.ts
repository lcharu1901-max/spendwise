import "server-only";
import type { SpendTxn } from "@/lib/analytics/summary";
import { monthlySeries } from "@/lib/analytics/periodic";
import { goalProgress, measuredReductions } from "@/lib/goals/progress";
import type { PeriodContext } from "@/lib/time/periods";
import { toLocalISODate } from "@/lib/time/periods";
import { fetchTransactions, requestContext } from "./spend-data";

export interface GoalRow {
  id: string; name: string; target_paise: number; target_date: string | null; tracking_method: "manual" | "spending_reduction";
  scope_category_id: string | null; scope_merchant_id: string | null; baseline_monthly_paise: number | null;
  baseline_start: string | null; baseline_end: string | null; status: "active" | "achieved" | "archived"; created_at: string;
}

type Scoped = SpendTxn & { categoryId?: string | null; merchantId?: string | null };
export const inScope = (t: Scoped, cat: string | null, mer: string | null) =>
  (!cat || t.categoryId === cat) && (!mer || t.merchantId === mer);

/** Net spend for the scope over the last 3 COMPLETE months, as a monthly average. */
export function baselineFor(txns: readonly Scoped[], c: PeriodContext, cat: string | null, mer: string | null) {
  const months = monthlySeries(txns.filter((t) => inScope(t, cat, mer)), c, 4).slice(0, 3);
  return { monthly: Math.round(months.reduce((s, m) => s + m.net, 0) / 3), start: months[0].start, end: months[2].end };
}

export async function getGoals() {
  const { profile, ctx, now, supabase } = await requestContext();
  const today = toLocalISODate(now, ctx.timezone);
  const [goals, contribs, cats, mers] = await Promise.all([
    supabase.from("savings_goals").select("id, name, target_paise, target_date, tracking_method, scope_category_id, scope_merchant_id, baseline_monthly_paise, baseline_start, baseline_end, status, created_at").order("created_at"),
    supabase.from("savings_goal_contributions").select("goal_id, amount_paise, kind").eq("kind", "manual"),
    supabase.from("categories").select("id, name").eq("is_archived", false).order("sort_order"),
    supabase.from("merchants").select("id, name").order("name"),
  ]);
  if (goals.error) throw new Error(`Could not load goals (${goals.error.code})`);
  const rows = (goals.data ?? []).map((g) => ({ ...g, target_paise: Number(g.target_paise), baseline_monthly_paise: g.baseline_monthly_paise == null ? null : Number(g.baseline_monthly_paise) })) as GoalRow[];
  const manual = new Map<string, number>();
  for (const c of contribs.data ?? []) manual.set(c.goal_id, (manual.get(c.goal_id) ?? 0) + Number(c.amount_paise));

  const reduction = rows.filter((g) => g.tracking_method === "spending_reduction");
  const txns = reduction.length ? await fetchTransactions(supabase, new Date(now.getTime() - 400 * 86_400_000), now) : [];
  const names = new Map([...(cats.data ?? []), ...(mers.data ?? [])].map((r) => [r.id, r.name]));

  const enriched = rows.map((g) => {
    const startedOn = toLocalISODate(new Date(g.created_at), ctx.timezone);
    let measured: { month: string; net: number; reduction: number }[] = [];
    if (g.tracking_method === "spending_reduction" && g.baseline_monthly_paise != null) {
      const startMonth = startedOn.slice(0, 7);
      const months = monthlySeries(txns.filter((t) => inScope(t, g.scope_category_id, g.scope_merchant_id)), ctx, 13)
        .filter((m) => !m.isPartial && m.start.slice(0, 7) > startMonth)
        .map((m) => ({ month: m.start, net: m.net }));
      measured = measuredReductions(g.baseline_monthly_paise, months);
    }
    const saved = (manual.get(g.id) ?? 0) + measured.reduce((s, m) => s + m.reduction, 0);
    const scope = [g.scope_category_id, g.scope_merchant_id].map((id) => (id ? names.get(id) : null)).filter(Boolean).join(" · ") || "All spending";
    return { ...g, startedOn, measured, scope, progress: goalProgress(g.target_paise, saved, startedOn, today, g.target_date) };
  });
  return {
    profile, today,
    active: enriched.filter((g) => g.status === "active"),
    done: enriched.filter((g) => g.status !== "active"),
    categories: cats.data ?? [], merchants: mers.data ?? [],
  };
}
