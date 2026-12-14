"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { publicEnv } from "@/lib/env/public";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/server/auth";
import { allow, clientIp, hashKey } from "@/server/security/rate-limit";

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.slice(0, 254) : undefined);

export type MagicLinkState = { status: "idle" | "sent" | "error"; message?: string; email?: string; kind?: "link" | "confirm" | "reset" };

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
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Invalid input", email: str(formData.get("email")) };

  const ip = await clientIp();
  if (!(await allow("magicLinkIp", hashKey(ip))) || !(await allow("magicLinkEmail", hashKey(parsed.data.email)))) {
    return { status: "error", message: "Too many attempts. Please wait a while and try again.", email: str(formData.get("email")) };
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { emailRedirectTo: callbackUrl(parsed.data.next), shouldCreateUser: true },
  });
  if (error) {
    console.error("[auth] magic link failed:", error.status, error.code);
    const message = error.status === 429 ? "Too many attempts. Please wait a minute and try again." : "We couldn't send the link. Please try again.";
    return { status: "error", message, email: parsed.data.email };
  }
  return { status: "sent", email: parsed.data.email, kind: "link" };
}

const passwordSchema = z.object({
  email: z.email("Enter a valid email address").max(254),
  password: z.string().min(1, "Enter your password").max(200),
  next: z.string().max(500).optional(),
});

/** Email + password sign-in for accounts created in the Supabase dashboard (no email is sent). */
export async function signInWithPassword(_prev: MagicLinkState, formData: FormData): Promise<MagicLinkState> {
  const parsed = passwordSchema.safeParse({ email: formData.get("email"), password: formData.get("password"), next: formData.get("next") || undefined });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Invalid input", email: str(formData.get("email")) };
  const ip = await clientIp();
  if (!(await allow("passwordIp", hashKey(ip))) || !(await allow("passwordEmail", hashKey(parsed.data.email)))) {
    return { status: "error", message: "Too many attempts. Please wait 15 minutes and try again.", email: str(formData.get("email")) };
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.password });
  if (error) {
    console.error("[auth] password sign-in failed:", error.status, error.code);
    return { status: "error", message: "Email or password is incorrect.", email: str(formData.get("email")) };
  }
  redirect(safeNextPath(parsed.data.next));
}

const newPassword = z.string().min(8, "Use at least 8 characters").max(72, "Use at most 72 characters");
const signUpSchema = z.object({ email: z.email("Enter a valid email address").max(254), password: newPassword, next: z.string().max(500).optional() });

/** Create an account with email + password. Signs in straight away when email confirmation is off in Supabase. */
export async function signUpWithPassword(_prev: MagicLinkState, formData: FormData): Promise<MagicLinkState> {
  const parsed = signUpSchema.safeParse({ email: formData.get("email"), password: formData.get("password"), next: formData.get("next") || undefined });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Invalid input", email: str(formData.get("email")) };
  if (!(await allow("signupIp", hashKey(await clientIp())))) return { status: "error", message: "Too many new accounts from this network. Please try again later.", email: str(formData.get("email")) };
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email, password: parsed.data.password,
    options: { emailRedirectTo: callbackUrl(parsed.data.next) },
  });
  if (error) {
    console.error("[auth] sign-up failed:", error.status, error.code);
    if (error.code === "user_already_exists") return { status: "error", message: "An account with this email already exists. Sign in instead.", email: str(formData.get("email")) };
    if (error.code === "weak_password") return { status: "error", message: "Choose a stronger password.", email: str(formData.get("email")) };
    if (error.status === 429) return { status: "error", message: "Too many attempts. Please wait a while and try again.", email: str(formData.get("email")) };
    return { status: "error", message: "We couldn't create the account. Please try again.", email: str(formData.get("email")) };
  }
  if (data.session) redirect(safeNextPath(parsed.data.next));
  return { status: "sent", email: parsed.data.email, kind: "confirm" };
}

/** Emails a password-reset link. Always reports success so it doesn't reveal which emails have accounts. */
export async function requestPasswordReset(_prev: MagicLinkState, formData: FormData): Promise<MagicLinkState> {
  const parsed = emailSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Invalid input", email: str(formData.get("email")) };
  if (!(await allow("magicLinkIp", hashKey(await clientIp()))) || !(await allow("resetEmail", hashKey(parsed.data.email)))) {
    return { status: "error", message: "Too many attempts. Please wait a while and try again.", email: str(formData.get("email")) };
  }
  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, { redirectTo: callbackUrl("/reset-password") });
  if (error) {
    console.error("[auth] reset email failed:", error.status, error.code);
    if (error.status === 429) return { status: "error", message: "Too many attempts. Please wait a while and try again.", email: str(formData.get("email")) };
  }
  return { status: "sent", email: parsed.data.email, kind: "reset" };
}

/** Sets a new password for the signed-in user (reached from the reset email). */
export async function updatePassword(_prev: MagicLinkState, formData: FormData): Promise<MagicLinkState> {
  const p = z.object({ password: newPassword, confirm: z.string() }).safeParse({ password: formData.get("password"), confirm: formData.get("confirm") });
  if (!p.success) return { status: "error", message: p.error.issues[0]?.message ?? "Invalid input", email: str(formData.get("email")) };
  if (p.data.password !== p.data.confirm) return { status: "error", message: "The passwords don't match.", email: str(formData.get("email")) };
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims) return { status: "error", message: "Your reset link has expired. Request a new one.", email: str(formData.get("email")) };
  const { error } = await supabase.auth.updateUser({ password: p.data.password });
  if (error) {
    console.error("[auth] password update failed:", error.status, error.code);
    return { status: "error", message: error.code === "same_password" ? "Choose a password you haven't used before." : "We couldn't update the password. Please try again.", email: str(formData.get("email")) };
  }
  redirect("/");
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
