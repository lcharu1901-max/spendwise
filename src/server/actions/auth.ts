"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { publicEnv } from "@/lib/env/public";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/server/auth";
import { allow, clientIp, hashKey } from "@/server/security/rate-limit";

export type MagicLinkState = { status: "idle" | "sent" | "error"; message?: string; email?: string };

const emailSchema = z.object({
  email: z.email("Enter a valid email address").max(254),
  next: z.string().max(500).optional(),
});

function callbackUrl(next?: string) {
  const url = new URL("/auth/callback", publicEnv.appUrl);
  const safe = safeNextPath(next);
  if (safe !== "/") url.searchParams.set("next", safe);
  return url.toString();
}

export async function sendMagicLink(_prev: MagicLinkState, formData: FormData): Promise<MagicLinkState> {
  const parsed = emailSchema.safeParse({ email: formData.get("email"), next: formData.get("next") || undefined });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Invalid input" };

  const ip = await clientIp();
  if (!(await allow("magicLinkIp", hashKey(ip))) || !(await allow("magicLinkEmail", hashKey(parsed.data.email)))) {
    return { status: "error", message: "Too many attempts. Please wait a while and try again." };
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { emailRedirectTo: callbackUrl(parsed.data.next), shouldCreateUser: true },
  });
  if (error) {
    console.error("[auth] magic link failed:", error.status, error.code);
    const message = error.status === 429 ? "Too many attempts. Please wait a minute and try again." : "We couldn't send the link. Please try again.";
    return { status: "error", message };
  }
  return { status: "sent", email: parsed.data.email };
}

export async function signInWithGoogle(formData: FormData) {
  const next = typeof formData.get("next") === "string" ? (formData.get("next") as string) : undefined;
  if (!(await allow("oauthStart", hashKey(await clientIp())))) redirect("/login?error=rate_limited");
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callbackUrl(next) },
  });
  if (error || !data.url) {
    console.error("[auth] google sign-in failed:", error?.code);
    redirect("/login?error=oauth");
  }
  redirect(data.url);
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
