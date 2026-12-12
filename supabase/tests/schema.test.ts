/**
 * Schema + RLS tests. Runs every migration against PGlite (real Postgres 17
 * compiled to WASM) on top of a minimal Supabase auth stub, then exercises
 * constraints and row-level security as two different users.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const dir = join(__dirname, "..");
let db: PGlite;
let alice: string;
let bob: string;

async function asUser<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}

const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync(join(__dirname, "supabase-stub.sql"), "utf8"));
  for (const f of readdirSync(join(dir, "migrations")).sort()) {
    await db.exec(readFileSync(join(dir, "migrations", f), "utf8"));
  }
  alice = (await one<{ id: string }>(`insert into auth.users (email) values ('alice@example.test') returning id`))!.id;
  bob = (await one<{ id: string }>(`insert into auth.users (email) values ('bob@example.test') returning id`))!.id;
}, 60_000);

describe("signup bootstrap", () => {
  it("creates profile, default categories and cash payment method", async () => {
    const u = await one<{ currency: string; timezone: string; week_starts_on: number }>(
      `select currency, timezone, week_starts_on from public.users where id = $1`, [alice]);
    expect(u).toEqual({ currency: "INR", timezone: "Asia/Kolkata", week_starts_on: 1 });
    const c = await one<{ n: number }>(`select count(*)::int n from public.categories where user_id = $1`, [alice]);
    expect(c!.n).toBe(16);
    const p = await one<{ n: number }>(`select count(*)::int n from public.payment_methods where user_id = $1`, [alice]);
    expect(p!.n).toBe(1);
  });
});

describe("row level security", () => {
  it("users only see their own rows", async () => {
    await asUser(alice, () =>
      db.query(`insert into transactions (user_id, occurred_at, description, amount_paise) values ($1, now(), 'Swiggy order', 45000)`, [alice]));
    const bobSees = await asUser(bob, () => one<{ n: number }>(`select count(*)::int n from transactions`));
    expect(bobSees!.n).toBe(0);
    const aliceSees = await asUser(alice, () => one<{ n: number }>(`select count(*)::int n from transactions`));
    expect(aliceSees!.n).toBe(1);
    const bobCats = await asUser(bob, () => one<{ n: number }>(`select count(*)::int n from categories`));
    expect(bobCats!.n).toBe(16);
  });

  it("cannot insert rows for another user", async () => {
    await expect(asUser(bob, () =>
      db.query(`insert into transactions (user_id, occurred_at, description, amount_paise) values ($1, now(), 'x', 100)`, [alice]))
    ).rejects.toThrow(/row-level security/);
  });

  it("cannot reference another user's category (composite FK)", async () => {
    const aliceCat = (await one<{ id: string }>(`select id from categories where user_id = $1 limit 1`, [alice]))!.id;
    await expect(asUser(bob, () =>
      db.query(`insert into transactions (user_id, occurred_at, description, amount_paise, category_id) values ($1, now(), 'x', 100, $2)`, [bob, aliceCat]))
    ).rejects.toThrow(/foreign key/);
  });

  it("anonymous role sees nothing", async () => {
    await db.exec(`set role anon`);
    await expect(db.query(`select * from transactions`)).rejects.toThrow(/permission denied/);
    await db.exec(`reset role`);
  });

  it("gmail token columns are not readable by the owner", async () => {
    await db.query(
      `insert into gmail_connections (user_id, google_email, google_sub, encrypted_refresh_token) values ($1, 'a@gmail.test', 'sub', 'v1:ciphertext')`,
      [alice]);
    const status = await asUser(alice, () => one<{ status: string }>(`select status from gmail_connections`));
    expect(status!.status).toBe("active");
    await expect(asUser(alice, () => db.query(`select encrypted_refresh_token from gmail_connections`)))
      .rejects.toThrow(/permission denied/);
    await expect(asUser(alice, () => db.query(`select * from gmail_connections`)))
      .rejects.toThrow(/permission denied/);
  });

  it("users cannot rewrite their audit trail", async () => {
    await expect(asUser(alice, () => db.query(`delete from transaction_events`))).rejects.toThrow(/permission denied/);
  });
});

describe("constraints", () => {
  it("rejects zero / negative amounts (paise must be positive integers)", async () => {
    await expect(db.query(`insert into transactions (user_id, occurred_at, description, amount_paise) values ($1, now(), 'x', 0)`, [alice]))
      .rejects.toThrow(/check constraint/);
    // Text input (how PostgREST forwards JSON values) must be a whole number of paise.
    // NOTE: a numeric *literal* 10.5 would be silently rounded by Postgres, which is
    // why the app layer (Zod paise schema) also enforces integers.
    await expect(db.query(`insert into transactions (user_id, occurred_at, description, amount_paise) values ($1, now(), 'x', $2)`, [alice, "10.5"]))
      .rejects.toThrow(/invalid input syntax/);
  });

  it("evidence is idempotent: same Gmail message cannot attach twice", async () => {
    const t = (await one<{ id: string }>(
      `insert into transactions (user_id, occurred_at, description, amount_paise, source) values ($1, now(), 'Amazon', 129900, 'gmail') returning id`, [alice]))!.id;
    await db.query(`insert into transaction_sources (user_id, transaction_id, source, external_id, evidence_type) values ($1, $2, 'gmail', 'msg-1', 'order_confirmation')`, [alice, t]);
    await db.query(`insert into transaction_sources (user_id, transaction_id, source, external_id, evidence_type) values ($1, $2, 'gmail', 'msg-2', 'bank_debit')`, [alice, t]);
    await expect(db.query(`insert into transaction_sources (user_id, transaction_id, source, external_id) values ($1, $2, 'gmail', 'msg-1')`, [alice, t]))
      .rejects.toThrow(/duplicate key/);
  });

  it("one overall budget per month (NULL category is unique)", async () => {
    await db.query(`insert into budgets (user_id, month, amount_paise) values ($1, '2026-12-01', 3000000)`, [alice]);
    await expect(db.query(`insert into budgets (user_id, month, amount_paise) values ($1, '2026-12-01', 1)`, [alice]))
      .rejects.toThrow(/duplicate key/);
    await expect(db.query(`insert into budgets (user_id, month, amount_paise) values ($1, '2026-12-05', 1)`, [alice]))
      .rejects.toThrow(/check constraint/);
  });

  it("only one running Gmail sync per connection", async () => {
    const c = (await one<{ id: string }>(`select id from gmail_connections where user_id = $1`, [alice]))!.id;
    await db.query(`insert into gmail_sync_history (user_id, connection_id, trigger) values ($1, $2, 'manual')`, [alice, c]);
    await expect(db.query(`insert into gmail_sync_history (user_id, connection_id, trigger) values ($1, $2, 'scheduled')`, [alice, c]))
      .rejects.toThrow(/duplicate key/);
  });

  it("refund links only from refund/reversal rows", async () => {
    const t = (await one<{ id: string }>(`select id from transactions where user_id = $1 limit 1`, [alice]))!.id;
    await expect(db.query(
      `insert into transactions (user_id, occurred_at, description, amount_paise, kind, refund_of_id) values ($1, now(), 'x', 100, 'expense', $2)`, [alice, t]))
      .rejects.toThrow(/check constraint/);
    await db.query(
      `insert into transactions (user_id, occurred_at, description, amount_paise, kind, refund_of_id) values ($1, now(), 'Refund', 100, 'refund', $2)`, [alice, t]);
  });

  it("records an audit event on update", async () => {
    const t = (await one<{ id: string }>(`select id from transactions where user_id = $1 and description = 'Swiggy order'`, [alice]))!.id;
    await asUser(alice, () => db.query(`update transactions set amount_paise = 50000 where id = $1`, [t]));
    const ev = await one<{ changes: Record<string, { from: number; to: number }> }>(
      `select changes from transaction_events where transaction_id = $1 and action = 'update'`, [t]);
    expect(ev!.changes.amount_paise).toEqual({ from: 45000, to: 50000 });
  });
});
