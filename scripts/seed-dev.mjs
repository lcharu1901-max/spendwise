#!/usr/bin/env node
/**
 * DEVELOPMENT SEED DATA — NOT REAL. For local development and previews only.
 *
 * Creates (or reuses) the user demo@spendwise.local / spendwise-demo-123 on a LOCAL Supabase stack and
 * adds ~70 days of clearly labelled sample transactions (tag "sample", description prefixed "[Sample]").
 * Refuses to run against anything that isn't localhost, or with NODE_ENV=production.
 *
 *   node scripts/seed-dev.mjs            # uses .env.local
 *   node scripts/seed-dev.mjs --reset    # delete this demo user's sample rows first
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = { ...process.env };
try {
  for (const line of readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n")) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && !env[m[1]]) env[m[1]] = m[2];
  }
} catch { /* rely on process env */ }

const url = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const anon = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const service = env.SUPABASE_SECRET_KEY;
if (env.NODE_ENV === "production") throw new Error("Refusing to seed with NODE_ENV=production.");
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) throw new Error(`Refusing to seed a non-local Supabase URL (${url || "unset"}).`);
if (!anon || !service) throw new Error("Set NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY (see scripts/local-stack/README.md).");

const EMAIL = "demo@spendwise.local", PASSWORD = "spendwise-demo-123";
const admin = createClient(url, service, { auth: { persistSession: false } });
const created = await admin.auth.admin.createUser({ email: EMAIL, password: PASSWORD, email_confirm: true });
if (created.error && !/already/i.test(created.error.message)) throw created.error;

const db = createClient(url, anon, { auth: { persistSession: false } });
const { error: signInError } = await db.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
if (signInError) throw signInError;

if (process.argv.includes("--reset")) {
  const { error } = await db.from("transactions").delete().contains("tags", ["sample"]);
  if (error) throw error;
  console.log("removed previous sample rows");
}

const { data: cats } = await db.from("categories").select("id, slug");
const cat = Object.fromEntries((cats ?? []).map((c) => [c.slug, c.id]));
const MERCHANTS = [
  ["Swiggy", "swiggy", "food-delivery", [18000, 65000], 0.55],
  ["Zomato", "zomato", "food-delivery", [20000, 70000], 0.35],
  ["Blinkit", "blinkit", "groceries", [15000, 120000], 0.3],
  ["BigBasket", "bigbasket", "groceries", [80000, 300000], 0.08],
  ["Amazon", "amazon", "shopping", [30000, 450000], 0.12],
  ["Uber", "uber", "travel-transport", [12000, 60000], 0.3],
  ["Indian Oil", "indian-oil", "fuel", [150000, 300000], 0.06],
  ["Starbucks", "starbucks", "dining-out", [30000, 90000], 0.1],
  ["BookMyShow", "bookmyshow", "entertainment", [40000, 120000], 0.04],
];
const merchantId = {};
for (const [name, slug, catSlug] of MERCHANTS) {
  const found = await db.from("merchants").select("id").eq("slug", slug).maybeSingle();
  merchantId[slug] = found.data?.id ?? (await db.from("merchants").insert({ name, slug, default_category_id: cat[catSlug] }).select("id").single()).data.id;
}

// Deterministic pseudo-random numbers so every seed looks the same.
let s = 42;
const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
const rows = [];
const today = new Date();
for (let d = 70; d >= 0; d--) {
  const day = new Date(today.getTime() - d * 86_400_000);
  for (const [name, slug, catSlug, [lo, hi], p] of MERCHANTS) {
    if (rnd() > p) continue;
    const at = new Date(day); at.setUTCHours(3 + Math.floor(rnd() * 14), Math.floor(rnd() * 60), 0, 0);
    if (at > today) continue;
    const amount = Math.round((lo + rnd() * (hi - lo)) / 100) * 100; // whole rupees, in paise
    rows.push({ occurred_at: at.toISOString(), description: `[Sample] ${name}`, amount_paise: amount, kind: "expense", status: "completed",
      merchant_id: merchantId[slug], category_id: cat[catSlug], tags: ["sample"] });
  }
}
// Monthly subscriptions + rent, on fixed days.
for (let m = 2; m >= 0; m--) {
  const base = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - m, 1, 4));
  for (const [desc, slug, amt, dom] of [["Netflix", "subscriptions", 64900, 5], ["Spotify", "subscriptions", 11900, 9], ["Rent", "rent-housing", 2500000, 1], ["Electricity bill", "bills-utilities", 185000, 12]]) {
    const at = new Date(base); at.setUTCDate(dom);
    // Same keys on every row: PostgREST bulk inserts send null (not the default) for missing keys.
    if (at <= today) rows.push({ occurred_at: at.toISOString(), description: `[Sample] ${desc}`, amount_paise: amt, kind: "expense", status: "completed",
      merchant_id: null, category_id: cat[slug], tags: ["sample"] });
  }
}
const { error } = await db.from("transactions").insert(rows);
if (error) throw error;
console.log(`inserted ${rows.length} SAMPLE transactions for ${EMAIL} (password: ${PASSWORD}) — development only`);

// Sample recurring budgets from two months ago (development only), then evaluate alerts.
const startMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 2, 1)).toISOString().slice(0, 10);
const { data: me } = await db.auth.getUser();
const budgets = [[null, 6000000], [cat["food-delivery"], 800000], [cat["shopping"], 600000]].map(([category_id, amount_paise]) => ({
  user_id: me.user.id, month: startMonth, category_id, amount_paise, is_recurring: true, active: true, alert_thresholds: [70, 85, 100],
}));
const b = await db.from("budgets").upsert(budgets, { onConflict: "user_id,month,category_id" });
if (b.error) throw b.error;
const r = await db.rpc("refresh_budget_alerts");
if (r.error) throw r.error;
console.log(`upserted ${budgets.length} sample budgets from ${startMonth}; ${r.data} new alert(s)`);
