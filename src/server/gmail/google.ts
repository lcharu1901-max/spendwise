import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { gmailEnv, serverEnv } from "@/lib/env/server";
import type { GmailMessage } from "@/lib/gmail/mime";

/**
 * Google OAuth 2.0 + Gmail REST calls, server-side only. The app uses its OWN Google Cloud OAuth
 * client; nothing here relies on any assistant's Gmail access.
 * Scope: gmail.readonly (search + read message content; no send, modify or delete).
 */
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const SCOPES = ["openid", "email", GMAIL_SCOPE];

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";

export class GoogleError extends Error {
  constructor(public status: number, public code: string) {
    super(`Google API error ${status}: ${code}`);
  }
}

export function redirectUri(): string {
  return new URL("/api/gmail/oauth/callback", serverEnv().NEXT_PUBLIC_APP_URL).toString();
}

export function newPkce(): { state: string; verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString("base64url");
  return { state: randomBytes(24).toString("base64url"), verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export function authorizationUrl(state: string, challenge: string, loginHint?: string): string {
  const p = new URLSearchParams({
    client_id: gmailEnv().GOOGLE_CLIENT_ID, redirect_uri: redirectUri(), response_type: "code",
    scope: SCOPES.join(" "), access_type: "offline", prompt: "consent", include_granted_scopes: "false",
    state, code_challenge: challenge, code_challenge_method: "S256",
  });
  if (loginHint) p.set("login_hint", loginHint);
  return `${AUTH_URL}?${p}`;
}

async function call(url: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
}

async function failure(res: Response): Promise<GoogleError> {
  let code = String(res.status);
  try {
    const j = (await res.json()) as { error?: string | { status?: string; message?: string } };
    code = typeof j.error === "string" ? j.error : j.error?.status ?? code;
  } catch { /* non-JSON body */ }
  return new GoogleError(res.status, code);
}

export interface TokenSet { access_token: string; expires_in: number; refresh_token?: string; scope: string; id_token?: string }

export async function exchangeCode(code: string, verifier: string): Promise<TokenSet> {
  const env = gmailEnv();
  const res = await call(TOKEN_URL, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, code_verifier: verifier, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri(), grant_type: "authorization_code" }),
  });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as TokenSet;
}

export async function refreshAccessToken(refreshToken: string): Promise<TokenSet> {
  const env = gmailEnv();
  const res = await call(TOKEN_URL, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ refresh_token: refreshToken, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, grant_type: "refresh_token" }),
  });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as TokenSet;
}

/** Best effort: Google returns 400 for tokens that are already invalid, which is fine on disconnect. */
export async function revokeToken(token: string): Promise<boolean> {
  try {
    const res = await call(REVOKE_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function userInfo(accessToken: string): Promise<{ sub: string; email: string; email_verified?: boolean }> {
  const res = await call(USERINFO_URL, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as { sub: string; email: string; email_verified?: boolean };
}

export async function listMessageIds(accessToken: string, q: string, pageToken?: string): Promise<{ ids: string[]; nextPageToken?: string }> {
  const p = new URLSearchParams({ q, maxResults: "100" });
  if (pageToken) p.set("pageToken", pageToken);
  const res = await call(`${GMAIL}/messages?${p}`, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw await failure(res);
  const j = (await res.json()) as { messages?: { id: string }[]; nextPageToken?: string };
  return { ids: (j.messages ?? []).map((m) => m.id), nextPageToken: j.nextPageToken };
}

export async function getMessage(accessToken: string, id: string): Promise<GmailMessage> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new GoogleError(400, "invalid_message_id");
  const res = await call(`${GMAIL}/messages/${id}?format=full`, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw await failure(res);
  return (await res.json()) as GmailMessage;
}

export async function profileHistoryId(accessToken: string): Promise<string | null> {
  const res = await call(`${GMAIL}/profile`, { headers: { authorization: `Bearer ${accessToken}` } });
  if (!res.ok) return null;
  return ((await res.json()) as { historyId?: string }).historyId ?? null;
}
