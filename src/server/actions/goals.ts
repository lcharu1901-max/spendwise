"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { amountInputSchema } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, zodFailure, type ActionResult } from "@/server/action-result";
import { requireUser } from "@/server/auth";
import { baselineFor } from "@/server/goals";
import { fetchTransactions, requestContext } from "@/server/spend-data";

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const uuidOrNull = z.union([z.literal(""), z.uuid()]).optional().transform((v) => v || null);
const goalSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  target: amountInputSchema,
  targetDate: z.union([z.literal(""), z.string().regex(isoDate)]).transform((v) => v || null),
  method: z.enum(["manual", "spending_reduction"]),
  categoryId: uuidOrNull,
  merchantId: uuidOrNull,
});
const contribSchema = z.object({
  amount: amountInputSchema,
  on: z.string().regex(isoDate, "Pick a date"),
  note: z.string().trim().max(500).optional().transform((v) => v || null),
});
const str = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string"));
const done = (message: string): ActionResult => { revalidatePath("/goals"); return { ok: true, message }; };

export async function createGoal(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireUser();
  const parsed = goalSchema.safeParse(str(fd));
  if (!parsed.success) return zodFailure(parsed.error);
  const d = parsed.data;
  const { ctx, now, supabase } = await requestContext();
  if (d.targetDate && d.targetDate < now.toISOString().slice(0, 10)) return { ok: false, error: "Target date is in the past.", fieldErrors: { targetDate: "Pick a future date" } };
  let baseline = {};
  if (d.method === "spending_reduction") {
    const txns = await fetchTransactions(supabase, new Date(now.getTime() - 130 * 86_400_000), now);
    const b = baselineFor(txns, ctx, d.categoryId, d.merchantId);
    if (b.monthly <= 0) return { ok: false, error: "There's no spending in that scope over the last 3 months to reduce.", fieldErrors: { categoryId: "No recent spending here" } };
    baseline = { baseline_monthly_paise: b.monthly, baseline_start: b.start, baseline_end: b.end };
  }
  const { error } = await supabase.from("savings_goals").insert({
    name: d.name, target_paise: d.target, target_date: d.targetDate, tracking_method: d.method,
    scope_category_id: d.method === "spending_reduction" ? d.categoryId : null,
    scope_merchant_id: d.method === "spending_reduction" ? d.merchantId : null, ...baseline,
  });
  if (error) return dbFailure(error, "Couldn't create the goal.");
  return done("Goal created");
}

export async function addContribution(goalId: string, _p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await requireUser();
  if (!z.uuid().safeParse(goalId).success) return { ok: false, error: "Invalid goal." };
  const parsed = contribSchema.safeParse(str(fd));
  if (!parsed.success) return zodFailure(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.from("savings_goal_contributions").insert({
    goal_id: goalId, amount_paise: parsed.data.amount, contributed_on: parsed.data.on, note: parsed.data.note, kind: "manual",
  });
  if (error) return dbFailure(error, "Couldn't add the amount.");
  return done("Added to goal");
}

export async function setGoalStatus(goalId: string, status: "active" | "achieved" | "archived"): Promise<ActionResult> {
  await requireUser();
  const p = z.object({ id: z.uuid(), status: z.enum(["active", "achieved", "archived"]) }).safeParse({ id: goalId, status });
  if (!p.success) return { ok: false, error: "Invalid request." };
  const supabase = await createClient();
  const { error } = await supabase.from("savings_goals").update({ status }).eq("id", goalId);
  if (error) return dbFailure(error, "Couldn't update the goal.");
  return done(status === "active" ? "Goal reopened" : status === "achieved" ? "Marked achieved" : "Goal archived");
}

export async function deleteGoal(goalId: string): Promise<ActionResult> {
  await requireUser();
  if (!z.uuid().safeParse(goalId).success) return { ok: false, error: "Invalid goal." };
  const supabase = await createClient();
  const { error } = await supabase.from("savings_goals").delete().eq("id", goalId);
  if (error) return dbFailure(error, "Couldn't delete the goal.");
  return done("Goal deleted");
}
