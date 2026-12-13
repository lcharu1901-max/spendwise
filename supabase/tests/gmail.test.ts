/** Phase 6 database rules: token secrecy, disconnect state, review/ledger write protection. */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

let db: PGlite;
let alice: string;
const q = async <T>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
async function as<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await fn(); } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`); }
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync(join(__dirname, "supabase-stub.sql"), "utf8"));
  const dir = join(__dirname, "..", "migrations");
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(join(dir, f), "utf8"));
  alice = (await q<{ id: string }>(`insert into auth.users (email) values ('a@x.test') returning id`))[0]!.id;
  await q(`insert into gmail_connections (user_id, google_email, google_sub, encrypted_refresh_token) values ($1, 'a@gmail.com', 's1', 'v1.a.b.c')`, [alice]);
}, 60_000);

describe("gmail connections", () => {
  it("owners can read status but never token columns", async () => {
    expect((await as(alice, () => q<{ status: string }>(`select status from gmail_connections`)))[0]!.status).toBe("active");
    await expect(as(alice, () => q(`select encrypted_refresh_token from gmail_connections`))).rejects.toThrow(/permission denied/);
    await expect(as(alice, () => q(`update gmail_connections set status = 'active', encrypted_refresh_token = 'x'`))).rejects.toThrow(/permission denied/);
  });

  it("an active connection needs a token; a revoked one may have none", async () => {
    await expect(q(`update gmail_connections set encrypted_refresh_token = null where user_id = $1`, [alice])).rejects.toThrow(/token_when_active/);
    await q(`update gmail_connections set status = 'revoked', encrypted_refresh_token = null, encrypted_access_token = null where user_id = $1`, [alice]);
    expect((await q<{ status: string }>(`select status from gmail_connections where user_id = $1`, [alice]))[0]!.status).toBe("revoked");
  });

  it("users cannot write the ledger, evidence or review rows directly", async () => {
    await expect(as(alice, () => q(`insert into gmail_processed_messages (user_id, gmail_message_id, outcome) values ($1, 'm1', 'ignored')`, [alice]))).rejects.toThrow(/permission denied/);
    await expect(as(alice, () => q(`insert into transaction_review_queue (user_id, external_id, extracted, confidence) values ($1, 'm1', '{}', 0.5)`, [alice]))).rejects.toThrow(/permission denied/);
  });
});
