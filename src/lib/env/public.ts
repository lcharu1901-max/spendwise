/**
 * Browser-safe environment. Only NEXT_PUBLIC_* values, which Next.js inlines at build time.
 * Must be referenced as literal `process.env.NEXT_PUBLIC_X` for inlining to work.
 */
export const publicEnv = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabasePublishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  /** Show "Continue with Google" only once the Google provider is enabled in Supabase. */
  googleSignIn: process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === "true",
};

export const isSupabaseConfigured = Boolean(publicEnv.supabaseUrl && publicEnv.supabasePublishableKey);
