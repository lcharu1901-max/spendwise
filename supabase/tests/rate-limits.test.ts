/** Phase 8: rate limiter is server-only and enforces its window. */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

let db: PGlite;
const q = async <T>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync(join(__dirname, "supabase-stub.sql"), "utf8"));
  const dir = join(__dirname, "..", "migrations");
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(join(dir, f), "utf8"));
}, 60_000);

describe("rate_limit_hit", () => {
  it("allows up to max hits per window, then refuses", async () => {
    await db.exec("set role service_role");
    try {
      const hit = async () => (await q<{ ok: boolean }>(`select public.rate_limit_hit('t:1', 3600, 2) as ok`))[0]!.ok;
      expect([await hit(), await hit(), await hit()]).toEqual([true, true, false]);
      expect((await q<{ ok: boolean }>(`select public.rate_limit_hit('t:2', 3600, 2) as ok`))[0]!.ok).toBe(true);
    } finally { await db.exec("reset role"); }
  });

  it("users and anonymous callers can neither call it nor read the table", async () => {
    for (const role of ["authenticated", "anon"]) {
      await db.exec(`set role ${role}`);
      try {
        await expect(q(`select public.rate_limit_hit('x', 60, 1)`)).rejects.toThrow(/permission denied/);
        await expect(q(`select * from public.rate_limits`)).rejects.toThrow(/permission denied/);
      } finally { await db.exec("reset role"); }
    }
  });
});
