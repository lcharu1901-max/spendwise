import "server-only";
import { io } from "next/cache";
import { buildOverview, overviewFetchStart, type OverviewData } from "@/lib/analytics/overview";
import { resolveFilter, type ResolvedFilter } from "@/lib/analytics/filters";
import { monthRange, toLocalISODate } from "@/lib/time/periods";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "./profile";
import { fetchTransactions } from "./spend-data";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Overall budget effective this month: this month's row, else the latest earlier recurring row. */
async function fetchMonthlyBudget(supabase: Supabase, monthStartISO: string): Promise<number | null> {
  const { data, error } = await supabase
    .from("budgets")
    .select("month, amount_paise, is_recurring")
    .is("category_id", null)
    .lte("month", monthStartISO)
    .order("month", { ascending: false })
    .limit(1);
  if (error) throw new Error(`Could not load budget (${error.code})`);
  const row = data?.[0];
  if (!row) return null;
  return row.month === monthStartISO || row.is_recurring ? Number(row.amount_paise) : null;
}

export async function getOverview(searchParams: Record<string, string | string[] | undefined>): Promise<{ data: OverviewData; filter: ResolvedFilter }> {
  const profile = await getProfile();
  await io(); // read the clock per request (Cache Components)
  const now = new Date();
  const ctx = { timezone: profile.timezone, weekStartsOn: profile.weekStartsOn, now };
  const filter = resolveFilter(searchParams, ctx);
  const supabase = await createClient();

  const [txns, categories, merchants, paymentMethods, budget] = await Promise.all([
    fetchTransactions(supabase, overviewFetchStart(ctx, filter.range), now.getTime() > filter.range.end.getTime() ? now : filter.range.end),
    supabase.from("categories").select("id, name, icon, color"),
    supabase.from("merchants").select("id, name"),
    supabase.from("payment_methods").select("id, name"),
    fetchMonthlyBudget(supabase, toLocalISODate(monthRange(ctx).start, profile.timezone)),
  ]);
  for (const r of [categories, merchants, paymentMethods]) if (r.error) throw new Error(`Could not load reference data (${r.error.code})`);

  const data = buildOverview({
    ctx, currency: profile.currency, txns,
    categories: categories.data ?? [], merchants: merchants.data ?? [], paymentMethods: paymentMethods.data ?? [],
    monthlyBudgetPaise: budget,
    filter: { range: filter.range, label: filter.label },
  });
  return { data, filter };
}
