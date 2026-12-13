import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { GoogleError, getMessage, listMessageIds, profileHistoryId, refreshAccessToken } from "./google";
import { runSyncCore, type SyncResult } from "./sync-core";
import { decryptToken, encryptToken } from "./tokens";

type Admin = ReturnType<typeof createAdminClient>;
export type SyncTrigger = "initial" | "manual" | "scheduled";

export interface ConnectionRow {
  id: string; user_id: string; status: string; encrypted_refresh_token: string | null; encrypted_access_token: string | null;
  access_token_expires_at: string | null; last_synced_at: string | null; initial_sync_from: string | null;
}

const STALE_RUN_MS = 15 * 60_000;

/** Valid access token, refreshed when within a minute of expiry. invalid_grant → needs_reauth. */
async function accessToken(db: Admin, c: ConnectionRow): Promise<string> {
  const exp = c.access_token_expires_at ? Date.parse(c.access_token_expires_at) : 0;
  if (c.encrypted_access_token && exp - Date.now() > 60_000) return decryptToken(c.user_id, "access", c.encrypted_access_token);
  if (!c.encrypted_refresh_token) throw new GoogleError(401, "no_refresh_token");
  const t = await refreshAccessToken(decryptToken(c.user_id, "refresh", c.encrypted_refresh_token));
  const patch: Record<string, unknown> = {
    encrypted_access_token: encryptToken(c.user_id, "access", t.access_token),
    access_token_expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(),
  };
  if (t.refresh_token) patch.encrypted_refresh_token = encryptToken(c.user_id, "refresh", t.refresh_token); // rotation
  await db.from("gmail_connections").update(patch).eq("id", c.id).eq("user_id", c.user_id);
  return t.access_token;
}

async function alert(db: Admin, userId: string, a: { kind: string; severity: string; title: string; body?: string; dedupe: string; payload?: object }) {
  await db.from("alerts").upsert(
    { user_id: userId, kind: a.kind, severity: a.severity, title: a.title, body: a.body ?? null, payload: a.payload ?? {}, dedupe_key: a.dedupe },
    { onConflict: "user_id,dedupe_key", ignoreDuplicates: true },
  );
}

export type RunOutcome = { ok: true; result: SyncResult } | { ok: false; reason: "not_connected" | "already_running" | "needs_reauth" | "failed"; message: string };

/** Sync one user's Gmail. Safe to call concurrently: a unique index allows one running sync per connection. */
export async function runGmailSync(userId: string, trigger: SyncTrigger, budgetMs: number): Promise<RunOutcome> {
  const db = createAdminClient();
  const deadline = Date.now() + budgetMs;
  const { data: c } = await db.from("gmail_connections")
    .select("id, user_id, status, encrypted_refresh_token, encrypted_access_token, access_token_expires_at, last_synced_at, initial_sync_from")
    .eq("user_id", userId).maybeSingle<ConnectionRow>();
  if (!c || c.status === "revoked") return { ok: false, reason: "not_connected", message: "Gmail is not connected." };
  if (c.status === "needs_reauth") return { ok: false, reason: "needs_reauth", message: "Reconnect Gmail to continue syncing." };

  // A crashed run must not block syncing forever.
  await db.from("gmail_sync_history").update({ status: "failed", error_message: "Timed out", finished_at: new Date().toISOString() })
    .eq("connection_id", c.id).eq("status", "running").lt("started_at", new Date(Date.now() - STALE_RUN_MS).toISOString());
  const { data: run, error: runErr } = await db.from("gmail_sync_history")
    .insert({ user_id: userId, connection_id: c.id, trigger, status: "running" }).select("id").single();
  if (runErr?.code === "23505") return { ok: false, reason: "already_running", message: "A sync is already running." };
  if (runErr || !run) return { ok: false, reason: "failed", message: "Couldn't start the sync." };

  const { data: profile } = await db.from("users").select("timezone, gmail_auto_save_threshold, gmail_review_threshold").eq("id", userId).single();
  try {
    const token = await accessToken(db, c);
    const api = {
      listMessageIds: (q: string, page?: string) => listMessageIds(token, q, page),
      getMessage: (id: string) => getMessage(token, id),
      historyId: () => profileHistoryId(token),
    };
    const result = await runSyncCore({
      db, userId, connectionId: c.id, timezone: profile?.timezone ?? "Asia/Kolkata",
      thresholds: { autoSave: Number(profile?.gmail_auto_save_threshold ?? 0.85), review: Number(profile?.gmail_review_threshold ?? 0.4) },
      api, now: new Date(), deadline,
    }, run.id, c.last_synced_at ? new Date(c.last_synced_at) : null, c.initial_sync_from);
    const historyId = await api.historyId();
    const finished = new Date().toISOString();
    await db.from("gmail_sync_history").update({ status: result.status, ...result.counters, errors: result.errors.slice(0, 50), end_history_id: historyId, finished_at: finished }).eq("id", run.id);
    // Only a complete run moves the "since" cursor; partial runs resume from the ledger.
    await db.from("gmail_connections").update({
      ...(result.remaining === 0 ? { last_synced_at: finished } : {}), history_id: historyId, last_error: result.errors.length ? `${result.errors.length} message(s) could not be processed` : null, status: "active",
    }).eq("id", c.id);
    if (result.counters.sent_to_review > 0) {
      await alert(db, userId, { kind: "review_pending", severity: "info", title: `${result.counters.sent_to_review} Gmail transaction${result.counters.sent_to_review === 1 ? "" : "s"} to review`, dedupe: `review:${run.id}` });
    }
    if (result.counters.transactions_created || result.counters.evidence_merged) await db.rpc("refresh_budget_alerts_for", { p_user: userId });
    return { ok: true, result };
  } catch (e) {
    const reauth = e instanceof GoogleError && (e.code === "invalid_grant" || e.status === 401 || e.code === "no_refresh_token");
    const message = reauth ? "Google access expired or was revoked. Reconnect Gmail." : e instanceof GoogleError ? `Gmail returned an error (${e.code}).` : "The sync failed.";
    if (!(e instanceof GoogleError)) console.error("[gmail-sync]", e instanceof Error ? e.message : e);
    await db.from("gmail_sync_history").update({ status: "failed", error_message: message, finished_at: new Date().toISOString() }).eq("id", run.id);
    await db.from("gmail_connections").update({ status: reauth ? "needs_reauth" : "error", last_error: message }).eq("id", c.id);
    await alert(db, userId, { kind: "gmail_sync_failed", severity: "warning", title: reauth ? "Reconnect Gmail" : "Gmail sync failed", body: message, dedupe: `gmail_failed:${new Date().toISOString().slice(0, 10)}` });
    return { ok: false, reason: reauth ? "needs_reauth" : "failed", message };
  }
}
