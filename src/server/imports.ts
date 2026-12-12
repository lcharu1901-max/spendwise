import "server-only";
import { createClient } from "@/lib/supabase/server";

export interface ImportBatchRow {
  id: string;
  filename: string | null;
  status: "pending" | "completed" | "failed" | "rolled_back";
  rowsTotal: number;
  rowsImported: number;
  rowsDuplicate: number;
  rowsInvalid: number;
  createdAt: string;
}

export async function listRecentImports(limit = 10): Promise<ImportBatchRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("import_batches")
    .select("id, filename, status, rows_total, rows_imported, rows_duplicate, rows_invalid, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`imports: ${error.code}`);
  return (data ?? []).map((b) => ({
    id: b.id, filename: b.filename, status: b.status, rowsTotal: b.rows_total, rowsImported: b.rows_imported,
    rowsDuplicate: b.rows_duplicate, rowsInvalid: b.rows_invalid, createdAt: b.created_at,
  }));
}
