"use client";
import { createBrowserClient } from "@supabase/ssr";
import { publicEnv } from "@/lib/env/public";

/** Browser client: publishable key only. All access is constrained by RLS. */
export function createClient() {
  return createBrowserClient(publicEnv.supabaseUrl, publicEnv.supabasePublishableKey);
}
