import { cookies } from "next/headers";
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthUser } from "@/server/auth";
import { exchangeCode, GMAIL_SCOPE, revokeToken, userInfo } from "@/server/gmail/google";
import { runGmailSync } from "@/server/gmail/sync";
import { currentKeyVersion, encryptToken } from "@/server/gmail/tokens";
import { INITIAL_DAYS } from "@/server/gmail/sync-core";

export const maxDuration = 60;
const COOKIE = "sw_gmail_oauth";
const cookieSchema = z.object({ state: z.string().min(20), verifier: z.string().min(43), uid: z.uuid() });

function back(request: Request, params: Record<string, string>) {
  return NextResponse.redirect(new URL(`/settings?${new URLSearchParams({ tab: "gmail", ...params })}`, request.url));
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const jar = await cookies();
  const raw = jar.get(COOKIE)?.value;
  jar.delete({ name: COOKIE, path: "/api/gmail/oauth" });
  const user = await getAuthUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  if (url.searchParams.get("error")) return back(request, { error: "denied" });

  let saved: z.infer<typeof cookieSchema>;
  try {
    saved = cookieSchema.parse(JSON.parse(raw ?? ""));
  } catch {
    return back(request, { error: "state" });
  }
  // CSRF / mix-up protection: state must match, and the flow must finish as the user who started it.
  if (saved.state !== url.searchParams.get("state") || saved.uid !== user.id) return back(request, { error: "state" });
  const code = url.searchParams.get("code");
  if (!code || code.length > 2048) return back(request, { error: "state" });

  try {
    const tokens = await exchangeCode(code, saved.verifier);
    const granted = tokens.scope.split(" ");
    if (!granted.includes(GMAIL_SCOPE)) {
      await revokeToken(tokens.access_token);
      return back(request, { error: "scope" });
    }
    if (!tokens.refresh_token) return back(request, { error: "no_refresh" });
    const info = await userInfo(tokens.access_token);
    const since = new Date(Date.now() - INITIAL_DAYS * 86_400_000).toISOString().slice(0, 10);
    const db = createAdminClient();
    const { error } = await db.from("gmail_connections").upsert({
      user_id: user.id, google_email: info.email, google_sub: info.sub, scopes: granted,
      encrypted_refresh_token: encryptToken(user.id, "refresh", tokens.refresh_token),
      encrypted_access_token: encryptToken(user.id, "access", tokens.access_token),
      access_token_expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
      key_version: currentKeyVersion(), status: "active", last_error: null, initial_sync_from: since,
      last_synced_at: null, history_id: null,
    }, { onConflict: "user_id" });
    if (error) throw new Error(`save connection (${error.code})`);
    // First sync runs after the redirect; progress is checkpointed, so later runs continue it.
    after(() => runGmailSync(user.id, "initial", 50_000).then(() => undefined));
    return back(request, { connected: "1" });
  } catch (e) {
    console.error("[gmail-oauth]", e instanceof Error ? e.message : e);
    return back(request, { error: "exchange" });
  }
}
