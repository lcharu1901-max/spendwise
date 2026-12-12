"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, type ActionResult } from "@/server/action-result";
import { requireUser } from "@/server/auth";

export async function markAlertRead(alertId: string): Promise<ActionResult> {
  await requireUser();
  if (!z.uuid().safeParse(alertId).success) return { ok: false, error: "Invalid alert." };
  const supabase = await createClient();
  const { error } = await supabase.from("alerts").update({ read_at: new Date().toISOString() }).eq("id", alertId).is("read_at", null);
  if (error) return dbFailure(error, "Couldn't update the alert.");
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function markAllAlertsRead(): Promise<ActionResult> {
  await requireUser();
  const supabase = await createClient();
  const { error } = await supabase.from("alerts").update({ read_at: new Date().toISOString() }).is("read_at", null);
  if (error) return dbFailure(error, "Couldn't update alerts.");
  revalidatePath("/", "layout");
  return { ok: true, message: "All alerts marked as read" };
}
