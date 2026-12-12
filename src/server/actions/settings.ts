"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { slugify } from "@/lib/merchants/normalize";
import { SUPPORTED_CURRENCIES } from "@/lib/money";
import { isValidTimeZone } from "@/lib/time/periods";
import {
  aliasFormSchema, categoryFormSchema, formDataToObject, merchantFormSchema, paymentMethodFormSchema,
} from "@/lib/transactions/schema";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, zodFailure, type ActionResult } from "@/server/action-result";
import { requireUser } from "@/server/auth";

const id = z.uuid();
const done = (message: string): ActionResult => {
  revalidatePath("/", "layout");
  return { ok: true, message };
};

// ---------------------------------------------------------------- profile ---
const profileSchema = z.object({
  displayName: z.preprocess((v) => (typeof v === "string" ? v.trim() || null : null), z.string().max(120).nullable()),
  currency: z.enum(SUPPORTED_CURRENCIES),
  timezone: z.string().refine(isValidTimeZone, "Unknown timezone"),
  weekStartsOn: z.coerce.number().int().min(1).max(7),
});

export async function updateProfile(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = profileSchema.safeParse(formDataToObject(fd));
  if (!parsed.success) return zodFailure(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase
    .from("users")
    .update({ display_name: parsed.data.displayName, currency: parsed.data.currency, timezone: parsed.data.timezone, week_starts_on: parsed.data.weekStartsOn })
    .eq("id", user.id);
  if (error) return dbFailure(error, "Couldn't save your preferences.");
  return done("Preferences saved");
}

// ------------------------------------------------------------- categories ---
async function uniqueSlug(table: "categories" | "merchants", base: string, excludeId?: string): Promise<string> {
  const supabase = await createClient();
  const { data } = await supabase.from(table).select("id, slug").like("slug", `${base}%`);
  const taken = new Set((data ?? []).filter((r) => r.id !== excludeId).map((r) => r.slug));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  return `${base}-${Date.now()}`;
}

export async function createCategory(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireUser();
  const parsed = categoryFormSchema.safeParse(formDataToObject(fd));
  if (!parsed.success) return zodFailure(parsed.error);
  const supabase = await createClient();
  const slug = await uniqueSlug("categories", slugify(parsed.data.name));
  const { error } = await supabase.from("categories").insert({
    name: parsed.data.name, slug, icon: parsed.data.icon, is_discretionary: parsed.data.isDiscretionary, sort_order: 500,
  });
  if (error) return dbFailure(error, "Couldn't create the category.");
  return done("Category created");
}

export async function updateCategory(categoryId: string, _p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireUser();
  if (!id.safeParse(categoryId).success) return { ok: false, error: "Invalid category." };
  const parsed = categoryFormSchema.safeParse(formDataToObject(fd));
  if (!parsed.success) return zodFailure(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.from("categories")
    .update({ name: parsed.data.name, icon: parsed.data.icon, is_discretionary: parsed.data.isDiscretionary })
    .eq("id", categoryId);
  if (error) return dbFailure(error, "Couldn't update the category.");
  return done("Category updated");
}

export async function setCategoryArchived(categoryId: string, archived: boolean): Promise<ActionResult> {
  await requireUser();
  if (!id.safeParse(categoryId).success) return { ok: false, error: "Invalid category." };
  const supabase = await createClient();
  const { error } = await supabase.from("categories").update({ is_archived: archived }).eq("id", categoryId);
  if (error) return dbFailure(error, "Couldn't update the category.");
  return done(archived ? "Category archived" : "Category restored");
}

/** Deleting a category leaves its transactions uncategorised (FK on delete set null). Defaults can only be archived. */
export async function deleteCategory(categoryId: string): Promise<ActionResult> {
  await requireUser();
  if (!id.safeParse(categoryId).success) return { ok: false, error: "Invalid category." };
  const supabase = await createClient();
  const cat = await supabase.from("categories").select("is_system").eq("id", categoryId).maybeSingle();
  if (!cat.data) return { ok: false, error: "Category not found." };
  if (cat.data.is_system) return { ok: false, error: "Default categories can be renamed or archived, not deleted." };
  const { error } = await supabase.from("categories").delete().eq("id", categoryId);
  if (error) return dbFailure(error, "Couldn't delete the category.");
  return done("Category deleted");
}

// -------------------------------------------------------------- merchants ---
export async function createMerchant(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireUser();
  const parsed = merchantFormSchema.safeParse(formDataToObject(fd));
  if (!parsed.success) return zodFailure(parsed.error);
  const supabase = await createClient();
  const slug = await uniqueSlug("merchants", slugify(parsed.data.name));
  const { error } = await supabase.from("merchants").insert({ name: parsed.data.name, slug, default_category_id: parsed.data.defaultCategoryId });
  if (error) return dbFailure(error, "Couldn't create the merchant.");
  return done("Merchant created");
}

export async function updateMerchant(merchantId: string, _p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireUser();
  if (!id.safeParse(merchantId).success) return { ok: false, error: "Invalid merchant." };
  const parsed = merchantFormSchema.safeParse(formDataToObject(fd));
  if (!parsed.success) return zodFailure(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.from("merchants")
    .update({ name: parsed.data.name, default_category_id: parsed.data.defaultCategoryId })
    .eq("id", merchantId);
  if (error) return dbFailure(error, "Couldn't update the merchant.");
  // Optionally apply the default category to this merchant's uncategorised transactions.
  if (fd.get("applyToUncategorised") === "on" && parsed.data.defaultCategoryId) {
    const r = await supabase.from("transactions").update({ category_id: parsed.data.defaultCategoryId })
      .eq("merchant_id", merchantId).is("category_id", null);
    if (r.error) return dbFailure(r.error, "Saved, but couldn't recategorise existing transactions.");
  }
  return done("Merchant updated");
}

export async function mergeMerchants(sourceId: string, targetId: string): Promise<ActionResult> {
  await requireUser();
  if (!id.safeParse(sourceId).success || !id.safeParse(targetId).success) return { ok: false, error: "Invalid merchant." };
  if (sourceId === targetId) return { ok: false, error: "Choose a different merchant to merge into." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("merge_merchants", { p_source: sourceId, p_target: targetId });
  if (error) return dbFailure(error, "Couldn't merge the merchants.");
  return done("Merchants merged — future matches will use the merged merchant");
}

export async function deleteMerchant(merchantId: string): Promise<ActionResult> {
  await requireUser();
  if (!id.safeParse(merchantId).success) return { ok: false, error: "Invalid merchant." };
  const supabase = await createClient();
  const { error } = await supabase.from("merchants").delete().eq("id", merchantId);
  if (error) return dbFailure(error, "Couldn't delete the merchant.");
  return done("Merchant deleted — its transactions are kept without a merchant");
}

export async function addMerchantAlias(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireUser();
  const parsed = aliasFormSchema.safeParse(formDataToObject(fd));
  if (!parsed.success) return zodFailure(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.from("merchant_aliases").insert({
    merchant_id: parsed.data.merchantId, pattern: parsed.data.pattern.toLowerCase(), match_type: parsed.data.matchType, priority: 100,
  });
  if (error) return dbFailure(error, "Couldn't add the alias.");
  return done("Alias added");
}

export async function deleteMerchantAlias(aliasId: string): Promise<ActionResult> {
  await requireUser();
  if (!id.safeParse(aliasId).success) return { ok: false, error: "Invalid alias." };
  const supabase = await createClient();
  const { error } = await supabase.from("merchant_aliases").delete().eq("id", aliasId);
  if (error) return dbFailure(error, "Couldn't remove the alias.");
  return done("Alias removed");
}

// -------------------------------------------------------- payment methods ---
export async function createPaymentMethod(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireUser();
  const parsed = paymentMethodFormSchema.safeParse(formDataToObject(fd));
  if (!parsed.success) return zodFailure(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.from("payment_methods").insert(parsed.data);
  if (error) return dbFailure(error, "Couldn't add the payment method.");
  return done("Payment method added");
}

export async function updatePaymentMethod(pmId: string, _p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireUser();
  if (!id.safeParse(pmId).success) return { ok: false, error: "Invalid payment method." };
  const parsed = paymentMethodFormSchema.safeParse(formDataToObject(fd));
  if (!parsed.success) return zodFailure(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.from("payment_methods").update(parsed.data).eq("id", pmId);
  if (error) return dbFailure(error, "Couldn't update the payment method.");
  return done("Payment method updated");
}

export async function setPaymentMethodArchived(pmId: string, archived: boolean): Promise<ActionResult> {
  await requireUser();
  if (!id.safeParse(pmId).success) return { ok: false, error: "Invalid payment method." };
  const supabase = await createClient();
  const { error } = await supabase.from("payment_methods").update({ is_archived: archived }).eq("id", pmId);
  if (error) return dbFailure(error, "Couldn't update the payment method.");
  return done(archived ? "Payment method archived" : "Payment method restored");
}

export async function deletePaymentMethod(pmId: string): Promise<ActionResult> {
  await requireUser();
  if (!id.safeParse(pmId).success) return { ok: false, error: "Invalid payment method." };
  const supabase = await createClient();
  const { error } = await supabase.from("payment_methods").delete().eq("id", pmId);
  if (error) return dbFailure(error, "Couldn't delete the payment method.");
  return done("Payment method deleted — its transactions are kept");
}
