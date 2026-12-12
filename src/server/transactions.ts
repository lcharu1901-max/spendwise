import "server-only";
import { cache } from "react";
import { z } from "zod";
import { PAGE_SIZE, toRpcArgs, type ListFilters } from "@/lib/transactions/list-filters";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "./profile";

export interface RefData {
  categories: { id: string; name: string; icon: string | null; slug: string; is_archived: boolean; is_system: boolean; is_discretionary: boolean }[];
  merchants: { id: string; name: string; default_category_id: string | null }[];
  paymentMethods: { id: string; name: string; type: string; is_archived: boolean }[];
}

export const getRefData = cache(async (): Promise<RefData> => {
  const supabase = await createClient();
  const [c, m, p] = await Promise.all([
    supabase.from("categories").select("id, name, icon, slug, is_archived, is_system, is_discretionary").order("sort_order").order("name"),
    supabase.from("merchants").select("id, name, default_category_id").order("name"),
    supabase.from("payment_methods").select("id, name, type, is_archived").order("name"),
  ]);
  for (const r of [c, m, p]) if (r.error) throw new Error(`Could not load reference data (${r.error.code})`);
  return { categories: c.data ?? [], merchants: m.data ?? [], paymentMethods: p.data ?? [] };
});

const row = z.object({
  id: z.string(), occurred_at: z.string(), description: z.string(), amount_paise: z.number().int(),
  kind: z.enum(["expense", "refund", "reversal"]), status: z.enum(["completed", "pending", "failed", "cancelled"]),
  category_id: z.string().nullable(), merchant_id: z.string().nullable(), payment_method_id: z.string().nullable(),
  reference: z.string().nullable(), source: z.enum(["manual", "gmail", "csv"]), is_excluded: z.boolean(),
  notes: z.string().nullable(), tags: z.array(z.string()), refund_of_id: z.string().nullable(),
});
export type TxnRow = z.infer<typeof row>;

export interface TxnSummary { rowCount: number; gross: number; refunds: number; net: number; expenseCount: number; refundCount: number }

export async function listTransactions(filters: ListFilters) {
  const profile = await getProfile();
  const supabase = await createClient();
  const args = toRpcArgs(filters, { timezone: profile.timezone });
  const from = (filters.page - 1) * PAGE_SIZE;

  const [list, summary] = await Promise.all([
    supabase.rpc("filter_transactions", args)
      .select("id, occurred_at, description, amount_paise, kind, status, category_id, merchant_id, payment_method_id, reference, source, is_excluded, notes, tags, refund_of_id")
      .order("occurred_at", { ascending: false })
      .order("id")
      .range(from, from + PAGE_SIZE - 1),
    supabase.rpc("summarise_transactions", args).single(),
  ]);
  if (list.error) throw new Error(`Could not load transactions (${list.error.code})`);
  if (summary.error) throw new Error(`Could not load totals (${summary.error.code})`);
  const s = summary.data as Record<string, number>;

  // Refunded totals for expenses on this page (to show "partially refunded" and cap refund dialogs).
  const raw: unknown[] = Array.isArray(list.data) ? list.data : list.data ? [list.data] : [];
  const rows = z.array(row).parse(raw);
  const expenseIds = rows.filter((r) => r.kind === "expense").map((r) => r.id);
  const refunded = new Map<string, number>();
  if (expenseIds.length) {
    const rf = await supabase.from("transactions").select("refund_of_id, amount_paise").in("refund_of_id", expenseIds).in("status", ["completed", "pending"]);
    for (const r of rf.data ?? []) refunded.set(r.refund_of_id!, (refunded.get(r.refund_of_id!) ?? 0) + r.amount_paise);
  }

  return {
    profile,
    rows: rows.map((r) => ({ ...r, refundedPaise: refunded.get(r.id) ?? 0 })),
    summary: { rowCount: Number(s.row_count), gross: Number(s.gross_paise), refunds: Number(s.refunds_paise), net: Number(s.net_paise), expenseCount: Number(s.expense_count), refundCount: Number(s.refund_count) } satisfies TxnSummary,
    page: filters.page,
    pageCount: Math.max(1, Math.ceil(Number(s.row_count) / PAGE_SIZE)),
  };
}

export interface HistoryEvent {
  id: string;
  action: "insert" | "update" | "delete";
  changes: Record<string, unknown>;
  created_at: string;
}

export async function getTransactionHistory(id: string): Promise<HistoryEvent[]> {
  if (!z.uuid().safeParse(id).success) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transaction_events")
    .select("id, action, changes, created_at")
    .eq("transaction_id", id)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(`Could not load history (${error.code})`);
  return data ?? [];
}
