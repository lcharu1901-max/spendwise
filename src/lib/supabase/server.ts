import "server-only";
import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { publicEnv } from "@/lib/env/public";

/**
 * Per-request server client acting AS the signed-in user (RLS applies).
 * Create a new one per request; never share across requests.
 * With Cache Components, call this only inside a <Suspense> boundary or a
 * Server Action / Route Handler, because it reads cookies.
 */
export async function createClient() {
  const cookieStore = await cookies();
  // supabase-js reads the clock (token expiry) on every auth/data call. Under Cache Components that
  // must follow io(); it resolves immediately during requests and in Server Actions.
  await io();
  return createServerClient(publicEnv.supabaseUrl, publicEnv.supabasePublishableKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component: cookies are read-only there.
          // The proxy refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}
