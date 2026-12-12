import "server-only";
import { createClient } from "@/lib/supabase/server";

export interface CategoryRow { id: string; name: string; icon: string | null; is_discretionary: boolean; is_system: boolean; is_archived: boolean }
export interface MerchantRow { id: string; name: string; default_category_id: string | null; aliases: { id: string; pattern: string; match_type: string }[] }
export interface PaymentMethodRow { id: string; name: string; type: string; provider: string | null; last4: string | null; is_archived: boolean }

export async function getCategories(): Promise<CategoryRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("categories")
    .select("id, name, icon, is_discretionary, is_system, is_archived").order("is_archived").order("sort_order").order("name");
  if (error) throw new Error(`categories: ${error.code}`);
  return data ?? [];
}

export async function getMerchants(): Promise<MerchantRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("merchants")
    .select("id, name, default_category_id, merchant_aliases(id, pattern, match_type)").order("name").limit(2000);
  if (error) throw new Error(`merchants: ${error.code}`);
  return (data ?? []).map((m) => ({ id: m.id, name: m.name, default_category_id: m.default_category_id, aliases: m.merchant_aliases ?? [] }));
}

export async function getPaymentMethods(): Promise<PaymentMethodRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("payment_methods")
    .select("id, name, type, provider, last4, is_archived").order("is_archived").order("name");
  if (error) throw new Error(`payment methods: ${error.code}`);
  return (data ?? []).map((p) => ({ ...p, last4: p.last4?.trim() ?? null }));
}
