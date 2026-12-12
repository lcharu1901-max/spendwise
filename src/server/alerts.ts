import "server-only";
import { z } from "zod";
import type { Supabase } from "./spend-data";

/**
 * Re-evaluate budget thresholds for the signed-in user (idempotent; see refresh_budget_alerts()).
 * Called after anything that changes spend or budgets. Best-effort: a failure here must never fail
 * the user's save, so it is logged and swallowed.
 */
export async function refreshBudgetAlerts(supabase: Supabase): Promise<void> {
  const { error } = await supabase.rpc("refresh_budget_alerts");
  if (error) console.error("[alerts] refresh failed", error.code);
}

const alertRow = z.object({
  id: z.string(),
  kind: z.string(),
  severity: z.enum(["info", "warning", "critical"]),
  title: z.string(),
  body: z.string().nullable(),
  payload: z.record(z.string(), z.unknown()),
  read_at: z.string().nullable(),
  created_at: z.string(),
});
export type AlertItem = z.infer<typeof alertRow>;

export async function listAlerts(supabase: Supabase, limit = 20): Promise<{ items: AlertItem[]; unread: number }> {
  const [list, count] = await Promise.all([
    supabase.from("alerts").select("id, kind, severity, title, body, payload, read_at, created_at").order("created_at", { ascending: false }).limit(limit),
    supabase.from("alerts").select("id", { count: "exact", head: true }).is("read_at", null),
  ]);
  if (list.error) throw new Error(`Could not load alerts (${list.error.code})`);
  return { items: (list.data ?? []).map((r) => alertRow.parse(r)), unread: count.count ?? 0 };
}
