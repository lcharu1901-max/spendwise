import "server-only";
import { isGmailConfigured } from "@/lib/env/server";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/server/profile";

/** Everything the Gmail settings tab shows. Reads as the user (RLS + column grants: no token columns). */
export async function getGmailSettings() {
  const supabase = await createClient();
  const [conn, history, users, pending] = await Promise.all([
    supabase.from("gmail_connections").select("google_email, status, auto_sync_enabled, last_synced_at, last_error, initial_sync_from, created_at").maybeSingle(),
    supabase.from("gmail_sync_history").select("id, trigger, status, messages_scanned, transactions_created, evidence_merged, sent_to_review, ignored, error_message, started_at, finished_at").order("started_at", { ascending: false }).limit(10),
    supabase.from("users").select("gmail_auto_save_threshold, gmail_review_threshold").single(),
    supabase.from("transaction_review_queue").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  const profile = await getProfile();
  return {
    configured: isGmailConfigured(),
    connection: conn.data,
    history: history.data ?? [],
    thresholds: { autoSave: Number(users.data?.gmail_auto_save_threshold ?? 0.85), review: Number(users.data?.gmail_review_threshold ?? 0.4) },
    pendingReview: pending.count ?? 0,
    timezone: profile.timezone,
  };
}

export interface ReviewItem {
  id: string;
  confidence: number;
  reasons: string[];
  extracted: { amount_paise: number | null; occurred_at: string; merchant_raw: string | null; merchant_name: string | null; reference: string | null; kind: "expense" | "refund"; email_type: string; payment_method_hint: string | null };
  suggested_merchant_id: string | null;
  suggested_category_id: string | null;
  email_from: string | null;
  email_subject: string | null;
  email_received_at: string | null;
  duplicate: { id: string; description: string; amount_paise: number; occurred_at: string } | null;
}

export async function getReviewQueue() {
  const supabase = await createClient();
  const profile = await getProfile();
  const [items, cats, merchants] = await Promise.all([
    supabase.from("transaction_review_queue")
      .select("id, confidence, reasons, extracted, suggested_merchant_id, suggested_category_id, email_from, email_subject, email_received_at, possible_duplicate_of")
      .eq("status", "pending").order("email_received_at", { ascending: false }).limit(100),
    supabase.from("categories").select("id, name").eq("is_archived", false).order("sort_order"),
    supabase.from("merchants").select("id, name").order("name"),
  ]);
  if (items.error) throw new Error(`Could not load the review queue (${items.error.code})`);
  const dupIds = [...new Set((items.data ?? []).map((i) => i.possible_duplicate_of).filter(Boolean))] as string[];
  const dups = dupIds.length ? (await supabase.from("transactions").select("id, description, amount_paise, occurred_at").in("id", dupIds)).data ?? [] : [];
  const dupById = new Map(dups.map((d) => [d.id, d]));
  return {
    profile,
    items: (items.data ?? []).map((i) => ({ ...i, confidence: Number(i.confidence), duplicate: i.possible_duplicate_of ? dupById.get(i.possible_duplicate_of) ?? null : null })) as ReviewItem[],
    categories: cats.data ?? [],
    merchants: merchants.data ?? [],
  };
}
