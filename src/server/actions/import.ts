"use server";
import { allow } from "@/server/security/rate-limit";
/**
 * Statement CSV import: preview (read-only) -> commit (one atomic RPC) -> optional undo.
 *
 * The browser keeps the File and sends it again on commit; the server re-parses it and checks the
 * content hash matches the preview, so row selections can't be applied to a different file and no
 * client-computed amounts or dates are ever trusted.
 */
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { refreshBudgetAlerts } from "@/server/alerts";
import { z } from "zod";
import {
  detectDateOrder, detectMapping, extractRows, MAX_FILE_BYTES, readCsv,
  type DateOrder, type Mapping, type RowError,
} from "@/lib/import/csv";
import { planRows, summarisePlan, type ExistingTxn, type PlannedRow, type PlanSummary } from "@/lib/import/plan";
import { resolveMerchant } from "@/lib/merchants/normalize";
import { toLocalISODate } from "@/lib/time/periods";
import { dedupeKey } from "@/lib/transactions/dedupe";
import { isTooFarInFuture, localDateTimeToInstant } from "@/lib/transactions/schema";
import { createClient } from "@/lib/supabase/server";
import { dbFailure, type ActionResult } from "@/server/action-result";
import { requireUser } from "@/server/auth";
import { categoryIdBySlug, loadAliases, resolveMerchantForText, type ResolvedMerchant } from "@/server/merchants";
import { getProfile } from "@/server/profile";

type Supabase = Awaited<ReturnType<typeof createClient>>;

const colIndex = z.number().int().min(0).max(200);
const mappingSchema = z.object({
  date: colIndex, description: colIndex,
  time: colIndex.optional(), amount: colIndex.optional(), debit: colIndex.optional(), credit: colIndex.optional(),
  drcr: colIndex.optional(), reference: colIndex.optional(),
}).refine((m) => m.amount !== undefined || m.debit !== undefined || m.credit !== undefined, { message: "Choose an amount column, or debit/credit columns" });
const dateOrderSchema = z.enum(["dmy", "mdy", "ymd"]);
const jsonField = <T extends z.ZodType>(schema: T) =>
  z.string().max(200_000).transform((s, ctx) => {
    try {
      return JSON.parse(s) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "Invalid JSON" });
      return z.NEVER;
    }
  }).pipe(schema);

export interface ImportPreview {
  fileName: string;
  fileHash: string;
  headers: string[];
  mapping: Mapping;
  mappingComplete: boolean;
  dateOrder: DateOrder;
  rows: PlannedRow[];
  errors: RowError[];
  errorCount: number;
  summary: PlanSummary;
}

async function readUpload(fd: FormData): Promise<{ name: string; text: string; hash: string } | { error: string }> {
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a CSV file." };
  if (file.size > MAX_FILE_BYTES) return { error: `File is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB. Split the statement by date range.` };
  const name = file.name.slice(0, 255);
  if (/\.(xlsx?|xlsm|ods|pdf)$/i.test(name)) {
    return { error: "Excel and PDF statements aren't supported yet. In your bank's portal, download the statement as CSV, or open it in Excel and use File → Save As → CSV." };
  }
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.subarray(0, 4).toString("latin1") === "PK\u0003\u0004") return { error: "That looks like an Excel file. Save it as CSV and try again." };
  const text = buf.toString("utf8");
  if (text.includes("\u0000")) return { error: "That doesn't look like a text CSV file." };
  return { name, text, hash: createHash("sha256").update(buf).digest("hex") };
}

/** Parse + plan. Shared by preview and commit so both see exactly the same rows. */
async function prepare(
  supabase: Supabase,
  text: string,
  requested: { mapping?: Mapping; dateOrder?: DateOrder },
  timezone: string,
) {
  const file = readCsv(text);
  const detected = detectMapping(file.headers);
  const mapping = requested.mapping ?? detected;
  const mappingComplete = mapping.date !== undefined && mapping.description !== undefined &&
    (mapping.amount !== undefined || mapping.debit !== undefined || mapping.credit !== undefined);
  const dateOrder = requested.dateOrder ?? (mapping.date !== undefined ? detectDateOrder(file.rows.map((r) => r[mapping.date!] ?? "")) : "dmy");

  const extracted = mappingComplete ? extractRows(file, mapping, dateOrder) : { rows: [], errors: [] };
  const now = new Date();
  const toInstant = (d: string, t: string) => localDateTimeToInstant(d, t, timezone);
  const errors = [...extracted.errors];
  const rows = extracted.rows.filter((r) => {
    if (isTooFarInFuture(toInstant(r.date, r.time ?? "00:00"), now)) {
      errors.push({ index: r.index, message: "Date is in the future", raw: file.rows[r.index] ?? [] });
      return false;
    }
    return true;
  });

  const [aliases, importedHashes, existing, merchants] = await Promise.all([
    loadAliases(supabase),
    loadImportedHashes(supabase, rows.map((r) => r.hash)),
    loadExisting(supabase, rows, timezone),
    supabase.from("merchants").select("id, name, slug").then(({ data, error }) => {
      if (error) throw new Error(`merchants: ${error.code}`);
      return new Map((data ?? []).map((m) => [m.id as string, { name: m.name as string, slug: m.slug as string }]));
    }),
  ]);

  const planned = planRows(rows, {
    importedHashes,
    existing,
    toInstant,
    merchantFor: (description) => {
      const r = resolveMerchant(description, aliases);
      if (r.kind === "none") return { key: null, name: null };
      if (r.kind === "alias") {
        const m = merchants.get(r.merchantId);
        return { key: m?.slug ?? null, name: m?.name ?? null };
      }
      return { key: r.slug, name: r.name };
    },
  });

  errors.sort((a, b) => a.index - b.index);
  return { file, mapping, mappingComplete, dateOrder, planned, errors };
}

async function loadImportedHashes(supabase: Supabase, hashes: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const chunks: string[][] = [];
  for (let i = 0; i < hashes.length; i += 150) chunks.push(hashes.slice(i, i + 150));
  await Promise.all(chunks.map(async (chunk) => {
    const { data, error } = await supabase.from("transaction_sources").select("external_id").eq("source", "csv").in("external_id", chunk);
    if (error) throw new Error(`sources: ${error.code}`);
    for (const r of data ?? []) out.add(r.external_id as string);
  }));
  return out;
}

async function loadExisting(supabase: Supabase, rows: { date: string }[], timezone: string): Promise<ExistingTxn[]> {
  if (!rows.length) return [];
  const dates = rows.map((r) => r.date).sort();
  const from = new Date(localDateTimeToInstant(dates[0]!, "00:00", timezone).getTime() - 3 * 86_400_000).toISOString();
  const to = new Date(localDateTimeToInstant(dates.at(-1)!, "23:59", timezone).getTime() + 3 * 86_400_000).toISOString();
  const out: ExistingTxn[] = [];
  for (let offset = 0; offset < 20_000; offset += 1000) {
    const { data, error } = await supabase
      .from("transactions")
      .select("id, occurred_at, amount_paise, kind, description, reference, merchants(slug)")
      .gte("occurred_at", from).lte("occurred_at", to)
      .in("status", ["completed", "pending"])
      .order("occurred_at").order("id")
      .range(offset, offset + 999);
    if (error) throw new Error(`existing: ${error.code}`);
    for (const t of data ?? []) {
      const m = t.merchants as { slug: string } | { slug: string }[] | null;
      out.push({
        id: t.id, occurredAt: new Date(t.occurred_at), amountPaise: Number(t.amount_paise), kind: t.kind,
        description: t.description, reference: t.reference, merchantKey: (Array.isArray(m) ? m[0]?.slug : m?.slug) ?? null,
      });
    }
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

const previewSchema = z.object({
  mapping: jsonField(mappingSchema).optional(),
  dateOrder: dateOrderSchema.optional(),
});

export async function previewCsvImport(_prev: unknown, fd: FormData): Promise<ActionResult<ImportPreview>> {
  const user = await requireUser();
  if (!(await allow("csvPreview", user.id))) return { ok: false, error: "Too many attempts. Please wait a while and try again." };
  const upload = await readUpload(fd);
  if ("error" in upload) return { ok: false, error: upload.error };
  const opts = previewSchema.safeParse({
    mapping: fd.get("mapping") || undefined,
    dateOrder: fd.get("dateOrder") || undefined,
  });
  if (!opts.success) return { ok: false, error: "Invalid column mapping." };

  try {
    const supabase = await createClient();
    const { timezone } = await getProfile();
    const p = await prepare(supabase, upload.text, opts.data, timezone);
    if (!p.file.rows.length) return { ok: false, error: "No rows found in that file." };
    return {
      ok: true,
      data: {
        fileName: upload.name, fileHash: upload.hash, headers: p.file.headers, mapping: p.mapping,
        mappingComplete: p.mappingComplete, dateOrder: p.dateOrder, rows: p.planned,
        errors: p.errors.slice(0, 100), errorCount: p.errors.length, summary: summarisePlan(p.planned),
      },
    };
  } catch (e) {
    console.error("[import preview]", e);
    return { ok: false, error: "Couldn't read that statement. Check it's a CSV export and try again." };
  }
}

const commitSchema = z.object({
  fileHash: z.string().regex(/^[0-9a-f]{64}$/),
  mapping: jsonField(mappingSchema),
  dateOrder: dateOrderSchema,
  selections: jsonField(z.array(z.object({ index: z.number().int().min(0), kind: z.enum(["expense", "refund", "reversal"]) })).max(5000)),
  paymentMethodId: z.union([z.uuid(), z.literal("")]).optional(),
});

export interface ImportResult {
  batchId: string;
  imported: number;
  skipped: number;
}

export async function commitCsvImport(fd: FormData): Promise<ActionResult<ImportResult>> {
  const user = await requireUser();
  if (!(await allow("csvCommit", user.id))) return { ok: false, error: "Too many attempts. Please wait a while and try again." };
  const upload = await readUpload(fd);
  if ("error" in upload) return { ok: false, error: upload.error };
  const parsed = commitSchema.safeParse({
    fileHash: fd.get("fileHash"), mapping: fd.get("mapping"), dateOrder: fd.get("dateOrder"),
    selections: fd.get("selections"), paymentMethodId: fd.get("paymentMethodId") ?? "",
  });
  if (!parsed.success) return { ok: false, error: "The import request was invalid. Preview the file again." };
  const input = parsed.data;
  if (input.fileHash !== upload.hash) return { ok: false, error: "The file changed since the preview. Preview it again." };
  if (!input.selections.length) return { ok: false, error: "Select at least one row to import." };

  const supabase = await createClient();
  const { timezone, currency } = await getProfile();
  let p: Awaited<ReturnType<typeof prepare>>;
  try {
    p = await prepare(supabase, upload.text, { mapping: input.mapping, dateOrder: input.dateOrder }, timezone);
  } catch (e) {
    console.error("[import commit]", e);
    return { ok: false, error: "Couldn't read that statement." };
  }

  const byIndex = new Map(p.planned.map((r) => [r.index, r]));
  const chosen: { row: PlannedRow; kind: "expense" | "refund" | "reversal" }[] = [];
  for (const s of input.selections) {
    const row = byIndex.get(s.index);
    if (!row || row.status === "imported") continue; // vanished or already imported: never re-insert
    // Debits are expenses; credits may only become refunds/reversals (no income in this app).
    if ((row.direction === "debit") !== (s.kind === "expense")) return { ok: false, error: `Row ${s.index + 1}: money in can only be imported as a refund.` };
    chosen.push({ row, kind: s.kind });
  }
  if (!chosen.length) return { ok: true, data: { batchId: "", imported: 0, skipped: input.selections.length }, message: "Everything selected was already imported." };

  if (input.paymentMethodId) {
    const pm = await supabase.from("payment_methods").select("id").eq("id", input.paymentMethodId).maybeSingle();
    if (!pm.data) return { ok: false, error: "Payment method not found." };
  }

  // Resolve (and create where needed) merchants once per distinct description.
  const ctx = { aliases: await loadAliases(supabase), categories: await categoryIdBySlug(supabase), cache: new Map<string, ResolvedMerchant>() };
  const byDescription = new Map<string, ResolvedMerchant>();
  for (const { row } of chosen) {
    if (!byDescription.has(row.description)) byDescription.set(row.description, await resolveMerchantForText(supabase, row.description, ctx));
  }

  const batch = await supabase
    .from("import_batches")
    .insert({
      filename: upload.name, rows_total: p.file.rows.length, rows_invalid: p.errors.length,
      rows_duplicate: p.planned.filter((r) => r.status === "imported").length,
      column_mapping: { ...p.mapping, dateOrder: p.dateOrder, currency },
    })
    .select("id")
    .single();
  if (batch.error) return dbFailure(batch.error, "Couldn't start the import.");

  const payload = chosen.map(({ row, kind }) => {
    const occurredAt = localDateTimeToInstant(row.date, row.time ?? "12:00", timezone);
    const m = byDescription.get(row.description)!;
    return {
      hash: row.hash,
      occurred_at: occurredAt.toISOString(),
      description: row.description,
      amount_paise: row.amountPaise,
      kind,
      merchant_id: m.merchantId,
      category_id: m.defaultCategoryId,
      payment_method_id: input.paymentMethodId || null,
      reference: row.reference,
      dedupe_key: dedupeKey(row.amountPaise, toLocalISODate(occurredAt, timezone)),
    };
  });

  const res = await supabase.rpc("import_statement_rows", { p_batch_id: batch.data.id, p_rows: payload }).single<{ imported: number; skipped: number }>();
  if (res.error) {
    await supabase.from("import_batches").update({ status: "failed", error_message: res.error.code ?? "error" }).eq("id", batch.data.id);
    return dbFailure(res.error, "The import failed. Nothing was saved.");
  }
  await refreshBudgetAlerts(supabase);
  revalidatePath("/", "layout");
  const { imported, skipped } = res.data;
  return {
    ok: true,
    data: { batchId: batch.data.id, imported, skipped },
    message: `Imported ${imported} transaction${imported === 1 ? "" : "s"}${skipped ? ` (${skipped} already imported)` : ""}.`,
  };
}

export async function undoImport(batchId: string): Promise<ActionResult<{ removed: number }>> {
  await requireUser();
  const id = z.uuid().safeParse(batchId);
  if (!id.success) return { ok: false, error: "Invalid import." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("rollback_import_batch", { p_batch_id: id.data });
  if (error) {
    if (error.hint === "batch_not_completed") return { ok: false, error: "That import was already undone." };
    return dbFailure(error, "Couldn't undo the import.");
  }
  await refreshBudgetAlerts(supabase);
  revalidatePath("/", "layout");
  const removed = Number(data);
  return { ok: true, data: { removed }, message: `Removed ${removed} imported transaction${removed === 1 ? "" : "s"}.` };
}
