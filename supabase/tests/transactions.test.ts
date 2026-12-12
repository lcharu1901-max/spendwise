/**
 * Phase 3 database behaviour: refund integrity, shared filter + totals, merchant merge.
 * Runs all migrations on PGlite with the Supabase auth stub, acting as real users via RLS.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

let db: PGlite;
let alice: string;
let bob: string;

async function as<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}
const q = async <T>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;

async function addTxn(uid: string, fields: Record<string, unknown>) {
  const cols = Object.keys(fields);
  const rows = await as(uid, () =>
    q<{ id: string }>(
      `insert into transactions (${cols.join(",")}) values (${cols.map((_, i) => `$${i + 1}`).join(",")}) returning id`,
      Object.values(fields),
    ));
  return rows[0]!.id;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync(join(__dirname, "supabase-stub.sql"), "utf8"));
  const dir = join(__dirname, "..", "migrations");
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(join(dir, f), "utf8"));
  alice = (await q<{ id: string }>(`insert into auth.users (email) values ('a@x.test') returning id`))[0]!.id;
  bob = (await q<{ id: string }>(`insert into auth.users (email) values ('b@x.test') returning id`))[0]!.id;
}, 60_000);

describe("user_id defaults to the caller", () => {
  it("inserts without user_id and stamps auth.uid()", async () => {
    const id = await addTxn(alice, { occurred_at: "2026-12-01T10:00:00Z", description: "Coffee", amount_paise: 25000 });
    const [row] = await q<{ user_id: string }>(`select user_id from transactions where id = $1`, [id]);
    expect(row!.user_id).toBe(alice);
  });
});

describe("refund integrity", () => {
  let orig: string;
  beforeAll(async () => {
    orig = await addTxn(alice, { occurred_at: "2026-12-02T10:00:00Z", description: "Amazon order", amount_paise: 100000 });
  });

  it("allows partial refunds up to the original amount", async () => {
    await addTxn(alice, { occurred_at: "2026-12-03T10:00:00Z", description: "Refund 1", amount_paise: 40000, kind: "refund", refund_of_id: orig });
    await addTxn(alice, { occurred_at: "2026-12-04T10:00:00Z", description: "Refund 2", amount_paise: 60000, kind: "refund", refund_of_id: orig });
  });

  it("rejects a refund that would exceed the original", async () => {
    await expect(addTxn(alice, { occurred_at: "2026-12-05T10:00:00Z", description: "Too much", amount_paise: 1, kind: "refund", refund_of_id: orig }))
      .rejects.toThrow(/exceed the original amount/);
  });

  it("failed refunds do not count toward the limit", async () => {
    await addTxn(alice, { occurred_at: "2026-12-05T10:00:00Z", description: "Failed", amount_paise: 500, kind: "refund", status: "failed", refund_of_id: orig });
  });

  it("cannot shrink a refunded expense below what was refunded", async () => {
    await expect(as(alice, () => q(`update transactions set amount_paise = 50000 where id = $1`, [orig]))).rejects.toThrow(/already refunded/);
  });

  it("cannot link a refund to another refund", async () => {
    const r = (await q<{ id: string }>(`select id from transactions where description = 'Refund 1'`))[0]!.id;
    await expect(addTxn(alice, { occurred_at: "2026-12-05T10:00:00Z", description: "x", amount_paise: 1, kind: "refund", refund_of_id: r }))
      .rejects.toThrow(/only be linked to an expense/);
  });

  it("cannot refund another user's expense", async () => {
    await expect(addTxn(bob, { occurred_at: "2026-12-05T10:00:00Z", description: "x", amount_paise: 1, kind: "refund", refund_of_id: orig }))
      .rejects.toThrow();
  });
});

describe("filter_transactions + summarise_transactions", () => {
  beforeAll(async () => {
    await addTxn(alice, { occurred_at: "2026-11-15T10:00:00Z", description: "50% off sale_item", amount_paise: 70000, tags: ["sale"] });
    await addTxn(alice, { occurred_at: "2026-11-16T10:00:00Z", description: "Pending order", amount_paise: 99900, status: "pending" });
    await addTxn(alice, { occurred_at: "2026-11-17T10:00:00Z", description: "Self transfer", amount_paise: 500000, is_excluded: true });
    await addTxn(bob, { occurred_at: "2026-11-15T10:00:00Z", description: "Bob coffee", amount_paise: 30000 });
  });

  it("totals count only completed, non-excluded rows and separate refunds", async () => {
    const [s] = await as(alice, () => q<Record<string, number>>(`select * from summarise_transactions()`));
    // expenses: 25000 + 100000 + 70000 ; refunds: 40000 + 60000 (failed refund excluded)
    expect(s).toMatchObject({ gross_paise: 195000, refunds_paise: 100000, net_paise: 95000, expense_count: 3, refund_count: 2 });
    expect(Number(s!.row_count)).toBe(8); // every row matches the (empty) filter, counted or not
  });

  it("never includes another user's rows", async () => {
    const [s] = await as(bob, () => q<Record<string, number>>(`select * from summarise_transactions()`));
    expect(s).toMatchObject({ gross_paise: 30000, row_count: 1 });
  });

  it("search treats % and _ literally", async () => {
    const hit = await as(alice, () => q(`select id from filter_transactions(p_search => '50%')`));
    expect(hit).toHaveLength(1);
    const literalUnderscore = await as(alice, () => q(`select id from filter_transactions(p_search => 'sale_item')`));
    expect(literalUnderscore).toHaveLength(1);
    const noWildcard = await as(alice, () => q(`select id from filter_transactions(p_search => '_')`));
    expect(noWildcard).toHaveLength(1); // only the row that really contains "_"
  });

  it("filters by date range, status, tag and uncategorised", async () => {
    const nov = await as(alice, () => q(`select id from filter_transactions(p_from => '2026-11-01', p_to => '2026-12-01')`));
    expect(nov).toHaveLength(3);
    expect(await as(alice, () => q(`select id from filter_transactions(p_statuses => array['pending'])`))).toHaveLength(1);
    expect(await as(alice, () => q(`select id from filter_transactions(p_tag => 'sale')`))).toHaveLength(1);
    expect(await as(alice, () => q(`select id from filter_transactions(p_uncategorised => true)`))).toHaveLength(8);
  });
});

describe("merge_merchants", () => {
  it("moves transactions, leaves an alias, deletes the source", async () => {
    const [src] = await as(alice, () => q<{ id: string }>(`insert into merchants (name, slug) values ('SWIGGY BLR', 'swiggy-blr') returning id`));
    const [dst] = await as(alice, () => q<{ id: string }>(`insert into merchants (name, slug) values ('Swiggy', 'swiggy') returning id`));
    const t = await addTxn(alice, { occurred_at: "2026-12-06T10:00:00Z", description: "SWIGGY BLR 123", amount_paise: 30000, merchant_id: src!.id });
    await as(alice, () => q(`select merge_merchants($1, $2)`, [src!.id, dst!.id]));
    expect((await q<{ merchant_id: string }>(`select merchant_id from transactions where id = $1`, [t]))[0]!.merchant_id).toBe(dst!.id);
    expect(await q(`select 1 from merchants where id = $1`, [src!.id])).toHaveLength(0);
    expect((await q<{ pattern: string }>(`select pattern from merchant_aliases where merchant_id = $1`, [dst!.id]))[0]!.pattern).toBe("swiggy blr");
  });

  it("cannot merge another user's merchants", async () => {
    const [m] = await as(alice, () => q<{ id: string }>(`insert into merchants (name, slug) values ('Zomato', 'zomato') returning id`));
    const [b] = await as(bob, () => q<{ id: string }>(`insert into merchants (name, slug) values ('Zomato', 'zomato') returning id`));
    await expect(as(bob, () => q(`select merge_merchants($1, $2)`, [m!.id, b!.id]))).rejects.toThrow(/not found/);
  });
});

describe("import_statement_rows", () => {
  const rows = [
    { hash: "h-1", occurred_at: "2026-12-01T06:30:00Z", description: "UPI-SWIGGY", amount_paise: 45000, kind: "expense", dedupe_key: "45000:2026-12-01" },
    { hash: "h-2", occurred_at: "2026-12-02T06:30:00Z", description: "REFUND AMAZON", amount_paise: 1000, kind: "refund", dedupe_key: "1000:2026-12-02", tags: ["statement"] },
  ];
  const newBatch = (uid: string) =>
    as(uid, () => q<{ id: string }>(`insert into import_batches (filename, rows_total) values ('s.csv', 2) returning id`)).then((r) => r[0]!.id);

  it("imports once; re-importing the same rows skips them", async () => {
    const b1 = await newBatch(alice);
    const [first] = await as(alice, () => q<{ imported: number; skipped: number }>(`select * from import_statement_rows($1, $2)`, [b1, JSON.stringify(rows)]));
    expect(first).toEqual({ imported: 2, skipped: 0 });

    const b2 = await newBatch(alice);
    const [second] = await as(alice, () => q<{ imported: number; skipped: number }>(`select * from import_statement_rows($1, $2)`, [b2, JSON.stringify(rows)]));
    expect(second).toEqual({ imported: 0, skipped: 2 });

    const [batch] = await q<{ status: string; rows_imported: number; rows_duplicate: number }>(`select status, rows_imported, rows_duplicate from import_batches where id = $1`, [b1]);
    expect(batch).toEqual({ status: "completed", rows_imported: 2, rows_duplicate: 0 });
    const [src] = await q<{ n: number }>(`select count(*)::int as n from transaction_sources where external_id in ('h-1','h-2') and evidence_type = 'statement_row'`);
    expect(src!.n).toBe(2);
  });

  it("a finished batch cannot be reused", async () => {
    const b = await newBatch(alice);
    await as(alice, () => q(`select * from import_statement_rows($1, '[]'::jsonb)`, [b]));
    await expect(as(alice, () => q(`select * from import_statement_rows($1, '[]'::jsonb)`, [b]))).rejects.toThrow(/already finished/);
  });

  it("the same hash for another user is independent, and batches are private", async () => {
    const b = await newBatch(bob);
    const [r] = await as(bob, () => q<{ imported: number }>(`select * from import_statement_rows($1, $2)`, [b, JSON.stringify(rows.slice(0, 1))]));
    expect(r!.imported).toBe(1);
    const aliceBatch = await newBatch(alice);
    await expect(as(bob, () => q(`select * from import_statement_rows($1, '[]'::jsonb)`, [aliceBatch]))).rejects.toThrow(/batch not found/);
  });

  it("cannot attach another user's merchant (composite FK) even though the function is security definer", async () => {
    const [m] = await q<{ id: string }>(`insert into merchants (user_id, name, slug) values ($1, 'Alice Shop', 'alice-shop') returning id`, [alice]);
    const b = await newBatch(bob);
    const evil = [{ hash: "h-evil", occurred_at: "2026-12-01T06:30:00Z", description: "x", amount_paise: 100, kind: "expense", merchant_id: m!.id }];
    await expect(as(bob, () => q(`select * from import_statement_rows($1, $2)`, [b, JSON.stringify(evil)]))).rejects.toThrow(/foreign key/);
  });

  it("rollback removes the batch's transactions and allows re-import", async () => {
    const rows3 = [{ hash: "h-3", occurred_at: "2026-12-03T06:30:00Z", description: "Uber", amount_paise: 30000, kind: "expense" }];
    const b = await newBatch(alice);
    await as(alice, () => q(`select * from import_statement_rows($1, $2)`, [b, JSON.stringify(rows3)]));
    const [n] = await as(alice, () => q<{ rollback_import_batch: number }>(`select rollback_import_batch($1)`, [b]));
    expect(n!.rollback_import_batch).toBe(1);
    const b2 = await newBatch(alice);
    const [again] = await as(alice, () => q<{ imported: number }>(`select * from import_statement_rows($1, $2)`, [b2, JSON.stringify(rows3)]));
    expect(again!.imported).toBe(1);
  });

  it("anon cannot call it", async () => {
    await db.exec(`set role anon`);
    try {
      await expect(q(`select * from import_statement_rows(gen_random_uuid(), '[]'::jsonb)`)).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec(`reset role`);
    }
  });
});
