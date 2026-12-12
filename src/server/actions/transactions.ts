"use server";
import { revalidatePath } from "next/cache";
import { refreshBudgetAlerts } from "@/server/alerts";
import { z } from "zod";
import { amountInputSchema } from "@/lib/money";
import { toLocalISODate } from "@/lib/time/periods";
import { bestDuplicate, dedupeKey, DUPLICATE_POSSIBLE, verdict } from "@/lib/transactions/dedupe";
import {
  formDataToObject, isTooFarInFuture, localDateTimeToInstant, transactionFormSchema, type TransactionForm,
} from "@/lib/transactions/schema";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, fieldError, zodFailure, type ActionResult } from "@/server/action-result";
import { requireUser } from "@/server/auth";
import { resolveMerchantForText, resolveTypedMerchant } from "@/server/merchants";
import { getProfile } from "@/server/profile";
import { getTransactionHistory, type HistoryEvent } from "@/server/transactions";

export interface DuplicateWarning {
  id: string;
  description: string;
  occurredAt: string;
  amountPaise: number;
  score: number;
}
export type SaveResult = ActionResult<{ id: string }> | { ok: false; error: string; duplicate: DuplicateWarning };

const idSchema = z.uuid();

/** Spend changed: re-check budget alerts, then refresh every page. */
async function revalidateAll() {
  await refreshBudgetAlerts(await createClient());
  revalidatePath("/", "layout");
}

async function buildRow(form: TransactionForm, timezone: string) {
  const supabase = await createClient();
  let occurredAt: Date;
  try {
    occurredAt = localDateTimeToInstant(form.date, form.time, timezone);
  } catch {
    return { error: fieldError("date", "That date doesn't exist") };
  }
  if (isTooFarInFuture(occurredAt, new Date())) {
    return { error: fieldError("date", "Date can't be in the future") };
  }

  // Merchant: explicit choice > typed name > auto-detected from the description.
  let merchantId = form.merchantId;
  let defaultCategoryId: string | null = null;
  if (merchantId) {
    const m = await supabase.from("merchants").select("id, default_category_id").eq("id", merchantId).maybeSingle();
    if (!m.data) return { error: fieldError("merchantId", "Merchant not found") };
    defaultCategoryId = m.data.default_category_id;
  } else {
    const r = form.merchantName
      ? await resolveTypedMerchant(supabase, form.merchantName)
      : await resolveMerchantForText(supabase, form.description);
    merchantId = r.merchantId;
    defaultCategoryId = r.defaultCategoryId;
  }

  return {
    supabase,
    row: {
      occurred_at: occurredAt.toISOString(),
      description: form.description,
      amount_paise: form.amount,
      kind: form.kind,
      status: form.status,
      category_id: form.categoryId ?? defaultCategoryId,
      merchant_id: merchantId,
      payment_method_id: form.paymentMethodId,
      reference: form.reference,
      notes: form.notes,
      tags: form.tags,
      is_excluded: form.isExcluded,
      dedupe_key: dedupeKey(form.amount, toLocalISODate(occurredAt, timezone)),
    },
  };
}

export async function createTransaction(_prev: SaveResult | null, formData: FormData): Promise<SaveResult> {
  await requireUser();
  const parsed = transactionFormSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return zodFailure(parsed.error);
  const { timezone } = await getProfile();
  const built = await buildRow(parsed.data, timezone);
  if ("error" in built) return built.error!;
  const { supabase, row } = built;

  // Soft duplicate check (same amount within ±72h) unless the user already confirmed.
  if (formData.get("confirmDuplicate") !== "1") {
    const at = new Date(row.occurred_at).getTime();
    const near = await supabase
      .from("transactions")
      .select("id, occurred_at, amount_paise, kind, description, reference, merchant_id")
      .eq("amount_paise", row.amount_paise)
      .eq("kind", row.kind)
      .gte("occurred_at", new Date(at - 72 * 3_600_000).toISOString())
      .lte("occurred_at", new Date(at + 72 * 3_600_000).toISOString())
      .limit(20);
    const best = bestDuplicate(
      { occurredAt: new Date(row.occurred_at), amountPaise: row.amount_paise, kind: row.kind, description: row.description, reference: row.reference, merchantKey: row.merchant_id },
      (near.data ?? []).map((n) => ({ ...n, occurredAt: new Date(n.occurred_at), amountPaise: n.amount_paise, merchantKey: n.merchant_id })),
    );
    if (best && best.score >= DUPLICATE_POSSIBLE) {
      return {
        ok: false,
        error: verdict(best.score) === "likely" ? "This looks like a transaction you already have." : "This might duplicate an existing transaction.",
        duplicate: { id: best.match.id, description: best.match.description, occurredAt: best.match.occurred_at, amountPaise: best.match.amount_paise, score: best.score },
      };
    }
  }

  const { data, error } = await supabase.from("transactions").insert({ ...row, source: "manual" }).select("id").single();
  if (error) return dbFailure(error, "Couldn't save the transaction.");
  await revalidateAll();
  return { ok: true, data: { id: data.id }, message: "Transaction added" };
}

export async function updateTransaction(id: string, _prev: SaveResult | null, formData: FormData): Promise<SaveResult> {
  await requireUser();
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Invalid transaction." };
  const parsed = transactionFormSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return zodFailure(parsed.error);
  const { timezone } = await getProfile();
  const built = await buildRow(parsed.data, timezone);
  if ("error" in built) return built.error!;
  const { supabase, row } = built;

  const existing = await supabase.from("transactions").select("refund_of_id, kind").eq("id", id).maybeSingle();
  if (!existing.data) return { ok: false, error: "Transaction not found." };
  // A linked refund must stay a refund/reversal (DB check also enforces this).
  if (existing.data.refund_of_id && row.kind === "expense") return { ok: false, error: "A linked refund can't be changed into an expense." };

  const { error } = await supabase.from("transactions").update(row).eq("id", id);
  if (error) return dbFailure(error, "Couldn't update the transaction.");
  await revalidateAll();
  return { ok: true, data: { id }, message: "Transaction updated" };
}

export async function deleteTransaction(id: string): Promise<ActionResult> {
  await requireUser();
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Invalid transaction." };
  const supabase = await createClient();
  const { error, count } = await supabase.from("transactions").delete({ count: "exact" }).eq("id", id);
  if (error) return dbFailure(error, "Couldn't delete the transaction.");
  if (!count) return { ok: false, error: "Transaction not found." };
  await revalidateAll();
  return { ok: true, message: "Transaction deleted" };
}

const refundSchema = z.object({
  amount: amountInputSchema,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.preprocess((v) => (v ? v : "12:00"), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)),
  kind: z.enum(["refund", "reversal"]).default("refund"),
  notes: z.preprocess((v) => (typeof v === "string" ? v.trim() || null : null), z.string().max(2000).nullable()),
});

/** Record a full or partial refund / reversal linked to an expense. The DB guarantees refunds never exceed it. */
export async function recordRefund(originalId: string, _prev: ActionResult<{ id: string }> | null, formData: FormData): Promise<ActionResult<{ id: string }>> {
  await requireUser();
  if (!idSchema.safeParse(originalId).success) return { ok: false, error: "Invalid transaction." };
  const parsed = refundSchema.safeParse(formDataToObject(formData));
  if (!parsed.success) return zodFailure(parsed.error);
  const { timezone } = await getProfile();
  const supabase = await createClient();

  const orig = await supabase
    .from("transactions")
    .select("id, kind, description, amount_paise, category_id, merchant_id, payment_method_id, occurred_at")
    .eq("id", originalId)
    .maybeSingle();
  if (!orig.data) return { ok: false, error: "Original transaction not found." };
  if (orig.data.kind !== "expense") return { ok: false, error: "Only expenses can be refunded." };

  let occurredAt: Date;
  try {
    occurredAt = localDateTimeToInstant(parsed.data.date, parsed.data.time, timezone);
  } catch {
    return fieldError("date", "That date doesn't exist");
  }
  if (isTooFarInFuture(occurredAt, new Date())) return fieldError("date", "Date can't be in the future");
  if (occurredAt.getTime() < new Date(orig.data.occurred_at).getTime()) {
    return fieldError("date", "A refund can't be dated before the purchase");
  }

  const { data, error } = await supabase
    .from("transactions")
    .insert({
      occurred_at: occurredAt.toISOString(),
      description: `${parsed.data.kind === "reversal" ? "Reversal" : "Refund"}: ${orig.data.description}`.slice(0, 500),
      amount_paise: parsed.data.amount,
      kind: parsed.data.kind,
      status: "completed",
      refund_of_id: orig.data.id,
      category_id: orig.data.category_id,
      merchant_id: orig.data.merchant_id,
      payment_method_id: orig.data.payment_method_id,
      notes: parsed.data.notes,
      source: "manual",
      dedupe_key: dedupeKey(parsed.data.amount, toLocalISODate(occurredAt, timezone)),
    })
    .select("id")
    .single();
  if (error) return dbFailure(error, "Couldn't record the refund.");
  await revalidateAll();
  return { ok: true, data: { id: data.id }, message: parsed.data.kind === "reversal" ? "Reversal recorded" : "Refund recorded" };
}

/** Change history for one transaction (RLS limits it to the caller's own events). */
export async function loadTransactionHistory(id: string): Promise<ActionResult<HistoryEvent[]>> {
  await requireUser();
  if (!idSchema.safeParse(id).success) return { ok: false, error: "Invalid transaction." };
  try {
    return { ok: true, data: await getTransactionHistory(id) };
  } catch {
    return { ok: false, error: "Couldn't load the history." };
  }
}
