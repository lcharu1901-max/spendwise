"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { effectiveBudgets, monthParam, type BudgetRow } from "@/lib/budgets/budgets";
import { amountInputSchema } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, zodFailure, type ActionResult } from "@/server/action-result";
import { refreshBudgetAlerts } from "@/server/alerts";
import { requireUser } from "@/server/auth";

const ALLOWED_THRESHOLDS = [50, 70, 85, 90, 100, 120] as const;

const budgetForm = z.object({
  month: z.string().transform((v, ctx) => monthParam(v) ?? (ctx.addIssue({ code: "custom", message: "Invalid month" }), z.NEVER)),
  categoryId: z.union([z.literal(""), z.uuid()]).transform((v) => v || null),
  amount: amountInputSchema,
  isRecurring: z.boolean(),
  thresholds: z.array(z.coerce.number().int().refine((n) => (ALLOWED_THRESHOLDS as readonly number[]).includes(n), "Invalid threshold")).max(6),
});

async function afterChange(supabase: Awaited<ReturnType<typeof createClient>>, message: string): Promise<ActionResult> {
  await refreshBudgetAlerts(supabase);
  revalidatePath("/", "layout");
  return { ok: true, message };
}

/** Create or replace the budget for one category (or overall) starting in a month. */
export async function saveBudget(_p: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = budgetForm.safeParse({
    month: fd.get("month"),
    categoryId: fd.get("categoryId") ?? "",
    amount: fd.get("amount"),
    isRecurring: fd.get("isRecurring") === "on" || fd.get("isRecurring") === "true",
    thresholds: fd.getAll("thresholds"),
  });
  if (!parsed.success) return zodFailure(parsed.error);
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("budgets").upsert(
    {
      user_id: user.id, month: d.month, category_id: d.categoryId, amount_paise: d.amount,
      is_recurring: d.isRecurring, active: true, alert_thresholds: [...new Set(d.thresholds)].sort((a, b) => a - b),
    },
    { onConflict: "user_id,month,category_id" },
  );
  if (error) return dbFailure(error, "Couldn't save the budget.");
  return afterChange(supabase, "Budget saved");
}

const stopSchema = z.object({ month: z.string(), categoryId: z.union([z.literal(""), z.uuid()]) });

/**
 * Remove a budget from a month onwards. If an earlier recurring budget would otherwise carry into
 * this month, an inactive marker row stops it; earlier months keep their history either way.
 */
export async function stopBudget(monthYm: string, categoryIdOrEmpty: string): Promise<ActionResult> {
  const user = await requireUser();
  const p = stopSchema.safeParse({ month: monthYm, categoryId: categoryIdOrEmpty });
  const month = p.success ? monthParam(p.data.month) : null;
  if (!p.success || !month) return { ok: false, error: "Invalid budget." };
  const categoryId = p.data.categoryId || null;
  const supabase = await createClient();

  let q = supabase.from("budgets").select("id, month, category_id, amount_paise, is_recurring, active, alert_thresholds").lt("month", month);
  q = categoryId ? q.eq("category_id", categoryId) : q.is("category_id", null);
  const { data: earlier, error: e1 } = await q;
  if (e1) return dbFailure(e1, "Couldn't update the budget.");
  const rows: BudgetRow[] = (earlier ?? []).map((r) => ({
    id: r.id, month: r.month, categoryId: r.category_id, amountPaise: Number(r.amount_paise),
    isRecurring: r.is_recurring, active: r.active, thresholds: r.alert_thresholds,
  }));
  const carriesIn = effectiveBudgets(rows, month).length > 0;

  // Later rows for the same category are left alone: they were set explicitly for those months.
  if (carriesIn) {
    const { error } = await supabase.from("budgets").upsert(
      { user_id: user.id, month, category_id: categoryId, amount_paise: 0, is_recurring: true, active: false },
      { onConflict: "user_id,month,category_id" },
    );
    if (error) return dbFailure(error, "Couldn't remove the budget.");
  } else {
    let del = supabase.from("budgets").delete().eq("month", month);
    del = categoryId ? del.eq("category_id", categoryId) : del.is("category_id", null);
    const { error } = await del;
    if (error) return dbFailure(error, "Couldn't remove the budget.");
  }
  return afterChange(supabase, "Budget removed from this month on");
}
