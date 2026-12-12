/**
 * Phase 5 database behaviour: effective budgets and idempotent budget alerts.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

let db: PGlite;
let alice: string;
let bob: string;
let food: string;
let month: string; // first day of current month in Asia/Kolkata

async function as<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}
const q = async <T>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const spend = (uid: string, paise: number, extra = "") =>
  as(uid, () => q(`insert into transactions (occurred_at, description, amount_paise${extra ? ", category_id" : ""})
                   values (now() - interval '1 minute', 'Test', $1${extra ? ", $2" : ""})`, extra ? [paise, extra] : [paise]));
const refresh = (uid: string) => as(uid, () => q<{ n: number }>(`select refresh_budget_alerts() as n`)).then((r) => r[0]!.n);
const alerts = (uid: string) => as(uid, () => q<{ dedupe_key: string; severity: string; title: string; payload: Record<string, unknown> }>(
  `select dedupe_key, severity, title, payload from alerts order by created_at, dedupe_key`));

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync(join(__dirname, "supabase-stub.sql"), "utf8"));
  const dir = join(__dirname, "..", "migrations");
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(join(dir, f), "utf8"));
  alice = (await q<{ id: string }>(`insert into auth.users (email) values ('a@x.test') returning id`))[0]!.id;
  bob = (await q<{ id: string }>(`insert into auth.users (email) values ('b@x.test') returning id`))[0]!.id;
  food = (await q<{ id: string }>(`select id from categories where user_id = $1 and slug = 'food-delivery'`, [alice]))[0]!.id;
  month = (await q<{ m: string }>(`select to_char(date_trunc('month', now() at time zone 'Asia/Kolkata'), 'YYYY-MM-DD') as m`))[0]!.m;
}, 60_000);

describe("effective budgets", () => {
  it("inherits recurring rows, lets a later row override, and stops at an inactive marker", async () => {
    const u = bob;
    await as(u, () => q(`insert into budgets (month, amount_paise) values (($1::date - interval '3 months')::date, 1000000)`, [month]));
    await as(u, () => q(`insert into budgets (month, amount_paise, is_recurring) values (($1::date - interval '1 month')::date, 500000, false)`, [month]));
    const eff = async () => (await as(u, () => q<{ amount_paise: string }>(`select amount_paise from effective_budgets($1, $2::date)`, [u, month])));
    // Last month's one-off row does not carry forward: the recurring row from 3 months ago applies.
    expect((await eff()).map((r) => Number(r.amount_paise))).toEqual([1000000]);
    await as(u, () => q(`insert into budgets (month, amount_paise, active) values ($1::date, 0, false)`, [month]));
    expect(await eff()).toEqual([]);
  });

  it("rejects a zero amount on an active budget", async () => {
    await expect(as(bob, () => q(`insert into budgets (month, amount_paise, category_id) values ($1::date, 0, null)`, [month])))
      .rejects.toThrow();
  });
});

describe("budget alerts", () => {
  beforeAll(async () => {
    await as(alice, () => q(`insert into budgets (month, amount_paise) values ($1::date, 1000000)`, [month]));            // ₹10,000 overall
    await as(alice, () => q(`insert into budgets (month, amount_paise, category_id) values ($1::date, 200000, $2)`, [month, food])); // ₹2,000 food
  });

  it("raises nothing below 70%", async () => {
    await spend(alice, 100000, food); // food 50%, overall 10%
    expect(await refresh(alice)).toBe(0);
  });

  it("raises only the highest crossed threshold and is idempotent", async () => {
    await spend(alice, 80000, food); // food 90% → 85 alert only
    expect(await refresh(alice)).toBe(1);
    expect(await refresh(alice)).toBe(0);
    const a = await alerts(alice);
    expect(a).toHaveLength(1);
    expect(a[0]!.dedupe_key).toBe(`budget:${food}:${month.slice(0, 7)}:85`);
    expect(a[0]).toMatchObject({ severity: "warning", title: "Food delivery budget 85% used" });
    expect(a[0]!.payload).toMatchObject({ threshold: 85, spent_paise: 180000, budget_paise: 200000 });
  });

  it("deducts refunds and ignores excluded or pending rows", async () => {
    await as(alice, () => q(`insert into transactions (occurred_at, description, amount_paise, category_id, is_excluded) values (now() - interval '1 minute', 'X', 900000, $1, true)`, [food]));
    await as(alice, () => q(`insert into transactions (occurred_at, description, amount_paise, category_id, status) values (now() - interval '1 minute', 'P', 900000, $1, 'pending')`, [food]));
    expect(await refresh(alice)).toBe(0);
  });

  it("escalates to exceeded at 100% and covers the overall budget", async () => {
    await spend(alice, 700000, food); // food 880%, overall 88%
    expect(await refresh(alice)).toBe(2);
    const titles = (await alerts(alice)).map((a) => a.title).sort();
    expect(titles).toEqual(["Food delivery budget 85% used", "Food delivery budget exceeded", "Monthly budget 85% used"]);
  });

  it("users cannot insert or delete alerts, may only mark them read, and never see others'", async () => {
    await expect(as(alice, () => q(`insert into alerts (kind, title, dedupe_key, user_id) values ('budget_threshold', 'x', 'x', $1)`, [alice]))).rejects.toThrow();
    await expect(as(alice, () => q(`update alerts set title = 'hacked'`))).rejects.toThrow();
    await as(alice, () => q(`update alerts set read_at = now()`));
    expect((await as(alice, () => q<{ c: number }>(`select count(*)::int c from alerts where read_at is null`)))[0]!.c).toBe(0);
    expect(await alerts(bob)).toEqual([]);
    await expect(as(alice, () => q(`delete from alerts`))).rejects.toThrow(/permission denied/);
    expect((await q<{ c: number }>(`select count(*)::int c from alerts where user_id = $1`, [alice]))[0]!.c).toBe(3);
  });

  it("the per-user variant is not callable by signed-in users and anon is denied", async () => {
    await expect(as(alice, () => q(`select refresh_budget_alerts_for($1)`, [bob]))).rejects.toThrow(/permission denied/);
    await db.exec(`set role anon`);
    await expect(q(`select refresh_budget_alerts()`)).rejects.toThrow();
    await db.exec(`reset role`);
  });
});
