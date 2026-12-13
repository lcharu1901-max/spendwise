"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { amountInputSchema } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, zodFailure, type ActionResult } from "@/server/action-result";
import { requireUser } from "@/server/auth";

const INTERVALS = ["weekly", "monthly", "quarterly", "semiannual", "annual", "custom"] as const;
const date = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).transform((v) => v || null);
const uuidOrNull = z.union([z.literal(""), z.uuid()]).transform((v) => v || null);

const subSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  amount: amountInputSchema,
  interval: z.enum(INTERVALS),
  intervalDays: z.union([z.literal(""), z.coerce.number().int().min(1).max(730)]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
  lastChargedOn: date,
  merchantId: uuidOrNull,
  categoryId: uuidOrNull,
  detection: z.enum(["auto", "manual"]).default("manual"),
  confidence: z.union([z.literal(""), z.coerce.number().min(0).max(1)]).transform((v) => (v === "" ? null : v)).optional(),
}).refine((v) => v.interval !== "custom" || v.intervalDays, { message: "Enter the number of days", path: ["intervalDays"] });

const done = (message: string): ActionResult => { revalidatePath("/subscriptions"); revalidatePath("/", "layout"); return { ok: true, message }; };
const str = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string"));

export async function saveSubscription(subscriptionId: string | null, _p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireUser();
  if (subscriptionId && !z.uuid().safeParse(subscriptionId).success) return { ok: false, error: "Invalid subscription." };
  const parsed = subSchema.safeParse(str(fd));
  if (!parsed.success) return zodFailure(parsed.error);
  const d = parsed.data;
  const row = {
    name: d.name, amount_paise: d.amount, billing_interval: d.interval, interval_days: d.interval === "custom" ? d.intervalDays : null,
    last_charged_on: d.lastChargedOn, merchant_id: d.merchantId, category_id: d.categoryId,
  };
  const supabase = await createClient();
  const { error } = subscriptionId
    ? await supabase.from("subscriptions").update(row).eq("id", subscriptionId)
    : await supabase.from("subscriptions").insert({ ...row, detection: d.detection, detection_confidence: d.confidence ?? null, user_confirmed: true, status: "active" });
  if (error) return dbFailure(error, "Couldn't save the subscription.");
  return done(subscriptionId ? "Subscription updated" : "Subscription added");
}

/** "Not a subscription": remembered so it isn't suggested again. */
export async function dismissDetected(name: string, merchantId: string | null, amountPaise: number, interval: string): Promise<ActionResult> {
  await requireUser();
  const p = z.object({ name: z.string().trim().min(1).max(80), merchantId: z.uuid().nullable(), amount: z.number().int().positive(), interval: z.enum(INTERVALS) })
    .safeParse({ name, merchantId, amount: amountPaise, interval });
  if (!p.success) return { ok: false, error: "Invalid suggestion." };
  const supabase = await createClient();
  const { error } = await supabase.from("subscriptions").insert({
    name: p.data.name, merchant_id: p.data.merchantId, amount_paise: p.data.amount, billing_interval: p.data.interval,
    interval_days: p.data.interval === "custom" ? 30 : null, status: "cancelled", detection: "auto", user_confirmed: false, notes: "Dismissed suggestion",
  });
  if (error) return dbFailure(error, "Couldn't dismiss the suggestion.");
  return done("Won't suggest this again");
}

export async function setSubscriptionStatus(subscriptionId: string, status: "active" | "paused" | "cancelled"): Promise<ActionResult> {
  await requireUser();
  if (!z.uuid().safeParse(subscriptionId).success || !["active", "paused", "cancelled"].includes(status)) return { ok: false, error: "Invalid request." };
  const supabase = await createClient();
  const { error } = await supabase.from("subscriptions").update({ status, cancelled_on: status === "cancelled" ? new Date().toISOString().slice(0, 10) : null }).eq("id", subscriptionId);
  if (error) return dbFailure(error, "Couldn't update the subscription.");
  return done(status === "cancelled" ? "Marked as cancelled" : status === "paused" ? "Paused" : "Resumed");
}

export async function deleteSubscription(subscriptionId: string): Promise<ActionResult> {
  await requireUser();
  if (!z.uuid().safeParse(subscriptionId).success) return { ok: false, error: "Invalid subscription." };
  const supabase = await createClient();
  const { error } = await supabase.from("subscriptions").delete().eq("id", subscriptionId);
  if (error) return dbFailure(error, "Couldn't delete the subscription.");
  return done("Subscription deleted");
}
