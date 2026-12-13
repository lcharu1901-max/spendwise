import "server-only";
import { addInterval, detectSubscriptions, monthlyEquivalent, renewalState, type BillingInterval, type DetectTxn } from "@/lib/subscriptions/detect";
import { toLocalISODate } from "@/lib/time/periods";
import { fetchTransactions, requestContext } from "./spend-data";

export interface SubscriptionRow {
  id: string; name: string; merchant_id: string | null; category_id: string | null; amount_paise: number;
  billing_interval: BillingInterval; interval_days: number | null; last_charged_on: string | null; next_expected_on: string | null;
  status: "active" | "paused" | "cancel_requested" | "cancelled"; detection: "auto" | "manual"; user_confirmed: boolean; notes: string | null;
}

const INTERVAL_DAYS: Record<BillingInterval, number> = { weekly: 7, monthly: 30, quarterly: 91, semiannual: 182, annual: 365, custom: 30 };

export async function getSubscriptions() {
  const { profile, ctx, now, supabase } = await requestContext();
  const today = toLocalISODate(now, ctx.timezone);
  const [txns, subs, merchants, cats] = await Promise.all([
    fetchTransactions(supabase, new Date(now.getTime() - 400 * 86_400_000), now),
    supabase.from("subscriptions").select("id, name, merchant_id, category_id, amount_paise, billing_interval, interval_days, last_charged_on, next_expected_on, status, detection, user_confirmed, notes").order("name"),
    supabase.from("merchants").select("id, name").order("name"),
    supabase.from("categories").select("id, name").eq("is_archived", false).order("sort_order"),
  ]);
  if (subs.error) throw new Error(`Could not load subscriptions (${subs.error.code})`);
  const rows = (subs.data ?? []).map((s) => ({ ...s, amount_paise: Number(s.amount_paise) })) as SubscriptionRow[];
  const merchantNames = new Map((merchants.data ?? []).map((m) => [m.id, m.name]));

  // Latest matching charge for each saved subscription (same merchant, amount within 15%).
  const lastCharge = (s: SubscriptionRow): string | null => {
    if (!s.merchant_id) return s.last_charged_on;
    const hit = txns.filter((t) => t.merchantId === s.merchant_id && t.kind === "expense" && t.status === "completed" && Math.abs(t.amountPaise - s.amount_paise) / s.amount_paise <= 0.15)
      .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0];
    const seen = hit ? toLocalISODate(hit.occurredAt, ctx.timezone) : null;
    return [seen, s.last_charged_on].filter(Boolean).sort().at(-1) ?? null;
  };
  const enriched = rows.map((s) => {
    const last = lastCharge(s);
    const next = last ? addInterval(last, s.billing_interval, s.interval_days) : s.next_expected_on;
    const days = s.interval_days ?? INTERVAL_DAYS[s.billing_interval];
    return { ...s, lastSeen: last, next, renewal: renewalState(next, today, days), monthly: monthlyEquivalent(s.amount_paise, s.billing_interval, s.interval_days) };
  });
  const tracked = enriched.filter((s) => s.status === "active" || s.status === "cancel_requested");
  const dismissed = new Set(rows.flatMap((s) => [s.merchant_id ? `merchant:${s.merchant_id}` : null, `name:${s.name.toLowerCase()}`]).filter(Boolean));
  const detected = detectSubscriptions(txns as DetectTxn[], merchantNames, now)
    .filter((d) => !dismissed.has(d.key) && !dismissed.has(`name:${d.name.toLowerCase()}`));

  return {
    profile, today,
    active: tracked.sort((a, b) => (a.next ?? "9999").localeCompare(b.next ?? "9999")),
    inactive: enriched.filter((s) => s.status === "paused" || (s.status === "cancelled" && s.user_confirmed)),
    detected,
    monthlyTotal: tracked.reduce((sum, s) => sum + s.monthly, 0),
    merchants: merchants.data ?? [], categories: cats.data ?? [],
  };
}
