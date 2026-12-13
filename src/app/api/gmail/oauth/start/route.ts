import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { isGmailConfigured } from "@/lib/env/server";
import { getAuthUser } from "@/server/auth";
import { allow } from "@/server/security/rate-limit";
import { authorizationUrl, newPkce } from "@/server/gmail/google";

const OAUTH_COOKIE = "sw_gmail_oauth";

/** Starts the app's own Google OAuth flow (PKCE + state bound to the signed-in user). */
export async function GET(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  if (!(await allow("gmailConnect", user.id))) return NextResponse.redirect(new URL("/settings?tab=gmail&error=rate_limited", request.url));
  if (!isGmailConfigured()) return NextResponse.redirect(new URL("/settings?tab=gmail&error=not_configured", request.url));
  const { state, verifier, challenge } = newPkce();
  (await cookies()).set(OAUTH_COOKIE, JSON.stringify({ state, verifier, uid: user.id }), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/gmail/oauth", maxAge: 600,
  });
  return NextResponse.redirect(authorizationUrl(state, challenge, user.email ?? undefined));
}
