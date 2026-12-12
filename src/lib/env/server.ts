/**
 * Server-only environment. Importing this from a Client Component fails the build
 * ("server-only"), so secrets can never be bundled for the browser.
 * Validation is lazy so `next build` works before optional integrations are configured.
 */
import "server-only";
import { z } from "zod";

const base64Key32 = z
  .string()
  .refine((v) => Buffer.from(v, "base64").length === 32, "must be 32 bytes, base64-encoded (openssl rand -base64 32)");

const serverSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(20),
  SUPABASE_SECRET_KEY: z.string().min(20),
  NEXT_PUBLIC_APP_URL: z.url(),
});

const gmailSchema = z.object({
  GOOGLE_CLIENT_ID: z.string().endsWith(".apps.googleusercontent.com"),
  GOOGLE_CLIENT_SECRET: z.string().min(10),
  TOKEN_ENCRYPTION_KEY: base64Key32,
  // Optional previous key, kept during rotation so old ciphertexts still decrypt.
  TOKEN_ENCRYPTION_KEY_PREVIOUS: base64Key32.optional(),
  CRON_SECRET: z.string().min(32, "use at least 32 random characters"),
});

let cachedServer: z.infer<typeof serverSchema> | undefined;
let cachedGmail: z.infer<typeof gmailSchema> | undefined;

function fail(scope: string, error: z.ZodError): never {
  const details = error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
  throw new Error(`Invalid ${scope} environment variables:\n${details}\nSee docs/CONFIGURATION.md`);
}

export function serverEnv() {
  if (!cachedServer) {
    const r = serverSchema.safeParse(process.env);
    if (!r.success) fail("server", r.error);
    cachedServer = r.data;
  }
  return cachedServer;
}

/** Only required once the Gmail integration is used. */
export function gmailEnv() {
  if (!cachedGmail) {
    const r = gmailSchema.safeParse(process.env);
    if (!r.success) fail("Gmail integration", r.error);
    cachedGmail = r.data;
  }
  return cachedGmail;
}

export function isGmailConfigured(): boolean {
  return gmailSchema.safeParse(process.env).success;
}
