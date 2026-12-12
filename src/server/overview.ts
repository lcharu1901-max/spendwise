import "server-only";
import { io } from "next/cache";
import { z } from "zod";
import { buildOverview, overviewFetchStart, type OverviewData, type OverviewTxn } from "@/lib/analytics/overview";
import { resolveFilter, type ResolvedFilter } from "@/lib/analytics/filters";
import { monthRange, toLocalISODate } from "@/lib/time/periods";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "./profile";

const PAGE = 1000; // PostgREST default max rows per request
const MAX_ROWS = 50_000; // safety valve; aggregate in SQL (Phase 4) beyond this

const txnRow = z.object({
  id: z.string(),
  occurred_at: z.string(),
  description: z.string(),
  amount_paise: z.number().int().positive(),
  kind: z.enum(["expense", "refund", "reversal"]),
  status: z.enum(["completed", "pending", "failed", "cancelled"]),
  is_excluded: z.boolean(),
  category_id: z.string().nullable(),
  merchant_id: z.string().nullable(),
  payment_method_id: z.string().nullable(),
});

type Supabase = Awaited<ReturnType<typeof createClient>>;

async function fetchTransactions(supabase: Supabase, from: Date, to: Date): Promise<OverviewTxn[]> {
  const out: OverviewTxn[] = [];
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
    const { data, error } = await supabase
      .from("transactions")
      .select("id, occurred_at, description, amount_paise, kind, status, is_excluded, category_id, merchant_id, payment_method_id")
      .gte("occurred_at", from.toISOString())
      .lt("occurred_at", to.toISOString())
      .order("occurred_at", { ascending: false })
      .order("id")
      .range(offset, offset + PAGE - 1);
    if (error) throw new Error(`Could not load transactions (${error.code})`);
    for (const raw of data ?? []) {
      const r = txnRow.parse(raw);
      out.push({
        id: r.id, occurredAt: new Date(r.occurred_at), description: r.description, amountPaise: r.amount_paise,
        kind: r.kind, status: r.status, isExcluded: r.is_excluded,
        categoryId: r.category_id, merchantId: r.merchant_id, paymentMethodId: r.payment_method_id,
      });
    }
    if (!data || data.length < PAGE) break;
  }
  return out;
}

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
