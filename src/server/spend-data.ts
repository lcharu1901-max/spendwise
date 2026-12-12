import "server-only";
import { io } from "next/cache";
import { z } from "zod";
import type { OverviewTxn } from "@/lib/analytics/overview";
import type { PeriodContext } from "@/lib/time/periods";
import { createClient } from "@/lib/supabase/server";
import { getProfile, type Profile } from "./profile";

const PAGE = 1000; // PostgREST max rows per request
const MAX_ROWS = 50_000; // safety valve for one user's history window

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

export type Supabase = Awaited<ReturnType<typeof createClient>>;

/** All of the user's transactions with occurred_at in [from, to). RLS scopes rows to the caller. */
export async function fetchTransactions(
  supabase: Supabase,
  from: Date,
  to: Date,
  filter?: { merchantId?: string },
): Promise<OverviewTxn[]> {
  const out: OverviewTxn[] = [];
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE) {
    let q = supabase
      .from("transactions")
      .select("id, occurred_at, description, amount_paise, kind, status, is_excluded, category_id, merchant_id, payment_method_id")
      .gte("occurred_at", from.toISOString())
      .lt("occurred_at", to.toISOString());
    if (filter?.merchantId) q = q.eq("merchant_id", filter.merchantId);
    const { data, error } = await q.order("occurred_at", { ascending: false }).order("id").range(offset, offset + PAGE - 1);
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

export interface RefMaps {
  categories: Map<string, { id: string; name: string; icon: string | null; color: string | null }>;
  merchants: Map<string, { id: string; name: string }>;
}

export async function fetchRefs(supabase: Supabase): Promise<RefMaps> {
  const [c, m] = await Promise.all([
    supabase.from("categories").select("id, name, icon, color"),
    supabase.from("merchants").select("id, name"),
  ]);
  for (const r of [c, m]) if (r.error) throw new Error(`Could not load reference data (${r.error.code})`);
  return {
    categories: new Map((c.data ?? []).map((x) => [x.id, x])),
    merchants: new Map((m.data ?? []).map((x) => [x.id, x])),
  };
}

/** Profile + the user's period context with "now" read per request (Cache Components). */
export async function requestContext(): Promise<{ profile: Profile; ctx: Required<PeriodContext>; now: Date; supabase: Supabase }> {
  const profile = await getProfile();
  await io();
  const now = new Date();
  const supabase = await createClient();
  return { profile, now, supabase, ctx: { timezone: profile.timezone, weekStartsOn: profile.weekStartsOn, now } };
}
