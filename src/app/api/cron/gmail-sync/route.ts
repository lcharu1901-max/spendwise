import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { gmailEnv, isGmailConfigured } from "@/lib/env/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { runGmailSync } from "@/server/gmail/sync";

export const maxDuration = 300;
const BUDGET_MS = 270_000;
const MIN_GAP_MS = 3 * 3_600_000; // auto-sync each connection at most every 3 hours

function authorised(request: Request): boolean {
  const got = Buffer.from(request.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${gmailEnv().CRON_SECRET}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Vercel Cron: syncs the stalest auto-sync connections within one time budget. */
export async function GET(request: Request) {
  if (!isGmailConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  if (!authorised(request)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const started = Date.now();
  const db = createAdminClient();
  const { data, error } = await db.from("gmail_connections").select("user_id, last_synced_at")
    .in("status", ["active", "error"]).eq("auto_sync_enabled", true)
    .or(`last_synced_at.is.null,last_synced_at.lt.${new Date(started - MIN_GAP_MS).toISOString()}`)
    .order("last_synced_at", { ascending: true, nullsFirst: true }).limit(25);
  if (error) return NextResponse.json({ error: "db" }, { status: 500 });
  const results: { ok: boolean; reason?: string }[] = [];
  for (const c of data ?? []) {
    const left = BUDGET_MS - (Date.now() - started);
    if (left < 20_000) break;
    const r = await runGmailSync(c.user_id, "scheduled", Math.min(left - 5_000, 60_000));
    results.push(r.ok ? { ok: true } : { ok: false, reason: r.reason });
  }
  return NextResponse.json({ processed: results.length, failed: results.filter((r) => !r.ok).length });
}
