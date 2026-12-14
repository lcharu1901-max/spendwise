import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

/** Named limits: [window seconds, max hits]. */
export const LIMITS = {
  magicLinkEmail: [3600, 5],
  magicLinkIp: [3600, 30],
  oauthStart: [3600, 20],
  passwordEmail: [900, 10],
  passwordIp: [900, 50],
  signupIp: [3600, 10],
  resetEmail: [3600, 3],
  gmailConnect: [3600, 10],
  export: [600, 10],
  csvPreview: [3600, 60],
  csvCommit: [3600, 20],
} as const satisfies Record<string, readonly [number, number]>;
export type LimitName = keyof typeof LIMITS;

export const hashKey = (v: string) => createHash("sha256").update(v.trim().toLowerCase()).digest("hex").slice(0, 32);

/** Best-effort client IP (Vercel sets x-forwarded-for; the first entry is the client). */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

/**
 * Returns true when allowed. Fails OPEN if the limiter itself errors (logged), so an outage of this
 * table never locks users out of their own data; authentication and RLS still apply.
 */
export async function allow(name: LimitName, subject: string): Promise<boolean> {
  const [windowSeconds, max] = LIMITS[name];
  const { data, error } = await createAdminClient().rpc("rate_limit_hit", { p_key: `${name}:${subject}`, p_window_seconds: windowSeconds, p_max: max });
  if (error) { console.error("[rate-limit] check failed:", error.code); return true; }
  return data === true;
}
