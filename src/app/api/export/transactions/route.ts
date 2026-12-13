import { NextResponse } from "next/server";
import { z } from "zod";
import { minorToDecimal, toCsv } from "@/lib/export/csv";
import { createClient } from "@/lib/supabase/server";
import { parseLocalDate } from "@/lib/time/periods";
import { getAuthUser } from "@/server/auth";
import { getProfile } from "@/server/profile";
import { allow } from "@/server/security/rate-limit";

const MAX_ROWS = 50_000;
const params = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** Download the signed-in user's transactions as CSV (RLS-scoped; optional local date range). */
export async function GET(request: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  if (!(await allow("export", user.id))) return NextResponse.json({ error: "too many exports; try again in a few minutes" }, { status: 429, headers: { "Retry-After": "600" } });
  const url = new URL(request.url);
  const p = params.safeParse({ from: url.searchParams.get("from") ?? undefined, to: url.searchParams.get("to") ?? undefined });
  if (!p.success) return NextResponse.json({ error: "invalid date range" }, { status: 400 });
  const profile = await getProfile();
  const tz = profile.timezone;
  const supabase = await createClient();
  let from: Date | null = null, to: Date | null = null;
  try {
    if (p.data.from) from = parseLocalDate(p.data.from, tz);
    if (p.data.to) to = new Date(parseLocalDate(p.data.to, tz).getTime() + 86_400_000); // inclusive end day
  } catch {
    return NextResponse.json({ error: "invalid date range" }, { status: 400 });
  }

  const [cats, merchants, pms] = await Promise.all([
    supabase.from("categories").select("id, name"), supabase.from("merchants").select("id, name"), supabase.from("payment_methods").select("id, name"),
  ]);
  const name = (rows: { id: string; name: string }[] | null) => new Map((rows ?? []).map((r) => [r.id, r.name]));
  const catN = name(cats.data), merN = name(merchants.data), pmN = name(pms.data);

  const rows: (string | number | boolean | null)[][] = [];
  for (let offset = 0; offset < MAX_ROWS; offset += 1000) {
    let q = supabase.from("transactions").select("id, occurred_at, description, amount_paise, currency, kind, status, category_id, merchant_id, payment_method_id, reference, source, is_excluded, tags, notes");
    if (from) q = q.gte("occurred_at", from.toISOString());
    if (to) q = q.lt("occurred_at", to.toISOString());
    const { data, error } = await q.order("occurred_at", { ascending: false }).order("id").range(offset, offset + 999);
    if (error) return NextResponse.json({ error: "export failed" }, { status: 500 });
    for (const t of data ?? []) {
      const d = new Date(t.occurred_at);
      const local = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d).replace(",", "");
      const [date, time] = local.split(" ");
      rows.push([date ?? "", time ?? "", t.description, minorToDecimal(Number(t.amount_paise)), t.currency, t.kind, t.status,
        t.category_id ? catN.get(t.category_id) ?? "" : "", t.merchant_id ? merN.get(t.merchant_id) ?? "" : "", t.payment_method_id ? pmN.get(t.payment_method_id) ?? "" : "",
        t.reference, t.source, t.is_excluded ? "yes" : "no", (t.tags ?? []).join(" "), t.notes, t.id]);
    }
    if (!data || data.length < 1000) break;
  }
  const csv = toCsv(["date", "time", "description", "amount", "currency", "type", "status", "category", "merchant", "payment_method", "reference", "source", "excluded", "tags", "notes", "id"], rows);
  const fname = `spendwise-transactions${p.data.from ? `-${p.data.from}` : ""}${p.data.to ? `-to-${p.data.to}` : ""}.csv`;
  return new NextResponse(`﻿${csv}`, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${fname}"`, "cache-control": "no-store" },
  });
}
