import type { z } from "zod";

export type ActionResult<T = undefined> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export function zodFailure(error: z.ZodError): { ok: false; error: string; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    fieldErrors[key] ??= issue.message;
  }
  return { ok: false, error: "Please fix the highlighted fields.", fieldErrors };
}

/** Translate Postgres / PostgREST errors into user-facing text without leaking internals. */
export function dbFailure(error: { code?: string; message?: string; hint?: string | null } | null, fallback: string): { ok: false; error: string } {
  if (error?.hint === "refund_exceeds_original") return { ok: false, error: "Refunds can't exceed the original amount." };
  if (error?.hint === "below_refunded_amount") return { ok: false, error: "The amount can't be lower than what has already been refunded." };
  if (error?.code === "23505") return { ok: false, error: "That already exists." };
  if (error?.code === "23503") return { ok: false, error: "A linked item no longer exists. Refresh and try again." };
  if (error?.code === "42501") return { ok: false, error: "You don't have permission to do that." };
  console.error("[db]", error?.code, error?.message);
  return { ok: false, error: fallback };
}

export function fieldError(field: string, message: string): { ok: false; error: string; fieldErrors: Record<string, string> } {
  return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: { [field]: message } };
}
