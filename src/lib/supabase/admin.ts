import "server-only";
import { createClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env/server";

/**
 * Privileged client (secret key) — BYPASSES RLS.
 * Use only in trusted server code that must write system-managed tables
 * (Gmail tokens, sync history, review queue) and ALWAYS scope queries by an
 * explicit, already-authenticated user_id.
 */
export function createAdminClient() {
  const env = serverEnv();
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
