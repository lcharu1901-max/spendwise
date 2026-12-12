import "server-only";
import { resolveMerchant, slugify, type AliasRule, type CategorySlug } from "@/lib/merchants/normalize";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export interface ResolvedMerchant {
  merchantId: string | null;
  defaultCategoryId: string | null;
}

export async function loadAliases(supabase: Supabase): Promise<AliasRule[]> {
  const { data, error } = await supabase.from("merchant_aliases").select("merchant_id, pattern, match_type, priority");
  if (error) throw new Error(`aliases: ${error.code}`);
  return (data ?? []).map((a) => ({ merchantId: a.merchant_id, pattern: a.pattern, matchType: a.match_type, priority: a.priority }));
}

export async function categoryIdBySlug(supabase: Supabase): Promise<Map<string, string>> {
  const { data, error } = await supabase.from("categories").select("id, slug");
  if (error) throw new Error(`categories: ${error.code}`);
  return new Map((data ?? []).map((c) => [c.slug as string, c.id as string]));
}

/** Find a merchant by slug, creating it if needed (race-safe via the (user_id, slug) unique key). */
export async function findOrCreateMerchant(
  supabase: Supabase,
  name: string,
  slug: string,
  defaultCategoryId: string | null,
): Promise<ResolvedMerchant> {
  const existing = await supabase.from("merchants").select("id, default_category_id").eq("slug", slug).maybeSingle();
  if (existing.error) throw new Error(`merchant lookup: ${existing.error.code}`);
  if (existing.data) return { merchantId: existing.data.id, defaultCategoryId: existing.data.default_category_id };

  const created = await supabase
    .from("merchants")
    .insert({ name, slug, default_category_id: defaultCategoryId })
    .select("id, default_category_id")
    .single();
  if (created.error?.code === "23505") {
    const again = await supabase.from("merchants").select("id, default_category_id").eq("slug", slug).single();
    if (again.error) throw new Error(`merchant lookup: ${again.error.code}`);
    return { merchantId: again.data.id, defaultCategoryId: again.data.default_category_id };
  }
  if (created.error) throw new Error(`merchant create: ${created.error.code}`);
  return { merchantId: created.data.id, defaultCategoryId: created.data.default_category_id };
}

/**
 * Resolve a merchant for a transaction from free text (typed merchant name or raw description).
 * Caches lookups per request through the `ctx` object when resolving many rows (CSV import).
 */
export async function resolveMerchantForText(
  supabase: Supabase,
  text: string,
  ctx?: { aliases?: AliasRule[]; categories?: Map<string, string>; cache?: Map<string, ResolvedMerchant> },
): Promise<ResolvedMerchant> {
  const aliases = ctx?.aliases ?? (await loadAliases(supabase));
  const r = resolveMerchant(text, aliases);
  if (r.kind === "none") return { merchantId: null, defaultCategoryId: null };
  if (r.kind === "alias") {
    const m = await supabase.from("merchants").select("id, default_category_id").eq("id", r.merchantId).maybeSingle();
    return m.data ? { merchantId: m.data.id, defaultCategoryId: m.data.default_category_id } : { merchantId: null, defaultCategoryId: null };
  }
  const cacheKey = r.slug;
  const hit = ctx?.cache?.get(cacheKey);
  if (hit) return hit;
  const categories = ctx?.categories ?? (await categoryIdBySlug(supabase));
  const catId = r.kind === "platform" ? categories.get(r.category satisfies CategorySlug) ?? null : null;
  const resolved = await findOrCreateMerchant(supabase, r.name, r.slug, catId);
  ctx?.cache?.set(cacheKey, resolved);
  return resolved;
}

/** A merchant name typed by the user is kept as typed (aliases and platforms still win). */
export async function resolveTypedMerchant(supabase: Supabase, typed: string): Promise<ResolvedMerchant> {
  const aliases = await loadAliases(supabase);
  const r = resolveMerchant(typed, aliases);
  if (r.kind === "alias" || r.kind === "platform") return resolveMerchantForText(supabase, typed, { aliases });
  const name = typed.trim().slice(0, 80);
  return findOrCreateMerchant(supabase, name, slugify(name), null);
}
