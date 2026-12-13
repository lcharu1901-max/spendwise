"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isGmailConfigured } from "@/lib/env/server";
import { amountInputSchema } from "@/lib/money";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { parseLocalDate } from "@/lib/time/periods";
import { dbFailure, zodFailure, type ActionResult } from "@/server/action-result";
import { refreshBudgetAlerts } from "@/server/alerts";
import { requireUser } from "@/server/auth";
import { revokeToken } from "@/server/gmail/google";
import { runGmailSync } from "@/server/gmail/sync";
import { decryptToken } from "@/server/gmail/tokens";
import { getProfile } from "@/server/profile";

const MANUAL_GAP_MS = 60_000;
const done = (message: string): ActionResult => { revalidatePath("/", "layout"); return { ok: true, message }; };

export async function syncGmailNow(): Promise<ActionResult> {
  const user = await requireUser();
  if (!isGmailConfigured()) return { ok: false, error: "Gmail isn't configured on this server." };
  const supabase = await createClient();
  // Rate limit: one manual sync a minute (sync history is readable by its owner).
  const { data: last } = await supabase.from("gmail_sync_history").select("started_at").order("started_at", { ascending: false }).limit(1).maybeSingle();
  if (last && Date.now() - Date.parse(last.started_at) < MANUAL_GAP_MS) return { ok: false, error: "Please wait a minute between syncs." };
  const r = await runGmailSync(user.id, "manual", 45_000);
  revalidatePath("/", "layout");
  if (!r.ok) return { ok: false, error: r.message };
  const c = r.result.counters;
  const parts = [`${c.transactions_created} added`, `${c.evidence_merged} matched to existing`, `${c.sent_to_review} to review`];
  return { ok: true, message: `Synced ${c.messages_scanned} email${c.messages_scanned === 1 ? "" : "s"}: ${parts.join(", ")}${r.result.remaining ? " — more to fetch, run again" : ""}.` };
}

/** Revoke Google access, delete stored tokens, keep history and transactions. */
export async function disconnectGmail(): Promise<ActionResult> {
  const user = await requireUser();
  const db = createAdminClient();
  const { data: c } = await db.from("gmail_connections").select("id, encrypted_refresh_token").eq("user_id", user.id).maybeSingle();
  if (!c) return { ok: false, error: "Gmail is not connected." };
  let revoked = false;
  if (c.encrypted_refresh_token && isGmailConfigured()) {
    try { revoked = await revokeToken(decryptToken(user.id, "refresh", c.encrypted_refresh_token)); } catch { revoked = false; }
  }
  const { error } = await db.from("gmail_connections").update({
    status: "revoked", encrypted_refresh_token: null, encrypted_access_token: null, access_token_expires_at: null, auto_sync_enabled: false,
  }).eq("id", c.id).eq("user_id", user.id);
  if (error) return dbFailure(error, "Couldn't disconnect Gmail.");
  return done(revoked ? "Gmail disconnected and access revoked" : "Gmail disconnected. Also remove SpendWise at myaccount.google.com/permissions if it is still listed.");
}

export async function setGmailAutoSync(enabled: boolean): Promise<ActionResult> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.from("gmail_connections").update({ auto_sync_enabled: Boolean(enabled) }).neq("status", "revoked");
  if (error) return dbFailure(error, "Couldn't update auto-sync.");
  return done(enabled ? "Auto-sync on" : "Auto-sync off");
}

const thresholdsSchema = z.object({
  autoSave: z.coerce.number().min(0.5, "At least 50%").max(1),
  review: z.coerce.number().min(0.1, "At least 10%").max(1),
}).refine((v) => v.review <= v.autoSave, { message: "Review threshold must not exceed the auto-save threshold", path: ["review"] });

export async function setGmailThresholds(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = thresholdsSchema.safeParse({ autoSave: Number(fd.get("autoSave")) / 100, review: Number(fd.get("review")) / 100 });
  if (!parsed.success) return zodFailure(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.from("users").update({ gmail_auto_save_threshold: parsed.data.autoSave, gmail_review_threshold: parsed.data.review }).eq("id", user.id);
  if (error) return dbFailure(error, "Couldn't save thresholds.");
  return done("Thresholds saved");
}

// ------------------------------------------------------------------ review queue ---
const id = z.uuid();

async function pendingItem(reviewId: string) {
  const supabase = await createClient(); // RLS: only the owner's rows are visible
  const { data } = await supabase.from("transaction_review_queue").select("id, external_id, extracted, confidence, status").eq("id", reviewId).maybeSingle();
  return data?.status === "pending" ? data : null;
}

const approveSchema = z.object({
  description: z.string().trim().min(1, "Description is required").max(500),
  amount: amountInputSchema,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  kind: z.enum(["expense", "refund"]),
  categoryId: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
  merchantId: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
});

export async function approveReview(reviewId: string, _p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  if (!id.safeParse(reviewId).success) return { ok: false, error: "Invalid item." };
  const parsed = approveSchema.safeParse(Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")));
  if (!parsed.success) return zodFailure(parsed.error);
  const item = await pendingItem(reviewId);
  if (!item) return { ok: false, error: "This item was already handled." };
  const profile = await getProfile();
  const d = parsed.data;
  const ex = item.extracted as { reference?: string | null; evidence_type?: string | null; occurred_at?: string };
  // Keep the email's time of day when the date was not changed; otherwise noon local.
  const occurredAt = ex.occurred_at && ex.occurred_at.startsWith(d.date) ? ex.occurred_at : new Date(parseLocalDate(d.date, profile.timezone).getTime() + 12 * 3_600_000).toISOString();
  const supabase = await createClient();
  const { data: txn, error } = await supabase.from("transactions").insert({
    occurred_at: occurredAt, description: d.description, amount_paise: d.amount, kind: d.kind, status: "completed",
    category_id: d.categoryId, merchant_id: d.merchantId, reference: ex.reference?.slice(0, 120) ?? null, source: "gmail",
  }).select("id").single();
  if (error || !txn) return dbFailure(error, "Couldn't save the transaction.");
  // Evidence rows are system-written: privileged client, explicit user_id, ownership already checked.
  const admin = createAdminClient();
  await admin.from("transaction_sources").insert({ user_id: user.id, transaction_id: txn.id, source: "gmail", external_id: item.external_id, evidence_type: ex.evidence_type ?? "other", confidence: item.confidence });
  await supabase.from("transaction_review_queue").update({ status: "approved", resolved_transaction_id: txn.id, resolved_at: new Date().toISOString() }).eq("id", reviewId);
  await refreshBudgetAlerts(supabase);
  return done("Transaction added");
}

export async function mergeReview(reviewId: string, transactionId: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!id.safeParse(reviewId).success || !id.safeParse(transactionId).success) return { ok: false, error: "Invalid item." };
  const item = await pendingItem(reviewId);
  if (!item) return { ok: false, error: "This item was already handled." };
  const supabase = await createClient();
  const { data: txn } = await supabase.from("transactions").select("id").eq("id", transactionId).maybeSingle(); // ownership via RLS
  if (!txn) return { ok: false, error: "That transaction no longer exists." };
  const admin = createAdminClient();
  const ex = item.extracted as { evidence_type?: string | null };
  const { error } = await admin.from("transaction_sources").insert({ user_id: user.id, transaction_id: transactionId, source: "gmail", external_id: item.external_id, evidence_type: ex.evidence_type ?? "other", confidence: item.confidence });
  if (error && error.code !== "23505") return dbFailure(error, "Couldn't attach the email.");
  await supabase.from("transaction_review_queue").update({ status: "merged", resolved_transaction_id: transactionId, resolved_at: new Date().toISOString() }).eq("id", reviewId);
  return done("Attached to the existing transaction — not counted twice");
}

export async function rejectReview(reviewId: string): Promise<ActionResult> {
  await requireUser();
  if (!id.safeParse(reviewId).success) return { ok: false, error: "Invalid item." };
  const supabase = await createClient();
  const { error } = await supabase.from("transaction_review_queue").update({ status: "rejected", resolved_at: new Date().toISOString() }).eq("id", reviewId).eq("status", "pending");
  if (error) return dbFailure(error, "Couldn't dismiss the item.");
  return done("Dismissed");
}
