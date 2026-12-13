// End-to-end smoke test against a running app + local stack (dev only).
// Usage: npm run stack:start && npm run seed:dev && npm run build && npx next start -p 3000, then npm run test:e2e
// Requires Playwright with Chromium (npx playwright install chromium if not present).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServerClient } from "@supabase/ssr";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const env = Object.fromEntries(readFileSync(".local-stack/env", "utf8").trim().split("\n").map((l) => l.split(/=(.*)/s).slice(0, 2)));
const tag = `E2E ${Date.now().toString(36)}`;
const results = [];
const step = async (name, fn) => {
  try { await fn(); results.push(["PASS", name]); } catch (e) { results.push(["FAIL", name, e.message.split("\n")[0]]); }
};
const assert = (c, m) => { if (!c) throw new Error(m); };

const browser = await chromium.launch();
const anon = await browser.newContext();
await step("signed-out visitors are redirected to /login", async () => {
  const p = await anon.newPage();
  await p.goto(`${BASE}/transactions`);
  assert(new URL(p.url()).pathname === "/login", `landed on ${p.url()}`);
});
await step("export API refuses anonymous callers", async () => {
  const r = await anon.request.get(`${BASE}/api/export/transactions`, { maxRedirects: 0 });
  assert([401, 307].includes(r.status()), `status ${r.status()}`);
});
await step("cron endpoint refuses calls without the secret", async () => {
  const r = await anon.request.get(`${BASE}/api/cron/gmail-sync`);
  assert([401, 503].includes(r.status()), `status ${r.status()}`); // 503 = CRON_SECRET not configured (fails closed)
});
await step("security headers are present", async () => {
  const h = (await anon.request.get(`${BASE}/login`)).headers();
  for (const k of ["content-security-policy", "x-frame-options", "x-content-type-options", "referrer-policy"]) assert(h[k], `missing ${k}`);
  assert(!h["x-powered-by"], "x-powered-by present");
});

const jar = new Map();
const sb = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
  cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (cs) => cs.forEach((c) => jar.set(c.name, c.value)) },
});
const { error } = await sb.auth.signInWithPassword({ email: "demo@spendwise.local", password: "spendwise-demo-123" });
if (error) throw new Error(`demo sign-in failed (run npm run seed:dev): ${error.message}`);
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
await ctx.addCookies([...jar].map(([name, value]) => ({ name, value, domain: new URL(BASE).hostname, path: "/" })));
const p = await ctx.newPage();
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => m.type() === "error" && errors.push(m.text()));

await step("add an expense and find it in the list", async () => {
  await p.goto(`${BASE}/transactions`);
  await p.getByRole("button", { name: "Add transaction" }).first().click();
  await p.getByLabel(/^Amount/).fill("123.45");
  await p.getByLabel("Description").fill(tag);
  await p.getByRole("button", { name: "Add transaction" }).last().click();
  await p.getByText(tag).first().waitFor({ timeout: 10_000 });
});
await step("CSV export contains the new expense", async () => {
  const r = await p.request.get(`${BASE}/api/export/transactions`);
  assert(r.status() === 200, `status ${r.status()}`);
  assert((await r.text()).includes(tag), "row missing from CSV");
});
await step("create a savings goal", async () => {
  await p.goto(`${BASE}/goals`);
  await p.getByRole("button", { name: "New goal" }).click();
  await p.getByLabel("Goal", { exact: true }).fill(tag);
  await p.getByLabel("Target amount").fill("10000");
  await p.getByRole("button", { name: "Create goal" }).click();
  await p.getByRole("heading", { name: tag }).waitFor({ timeout: 10_000 });
  await p.getByRole("button", { name: "Add amount" }).last().click();
  await p.getByLabel("Amount", { exact: true }).fill("2500");
  await p.getByRole("button", { name: "Add", exact: true }).click();
  await p.getByText("₹2,500").first().waitFor({ timeout: 10_000 });
});
await step("add a subscription manually", async () => {
  await p.goto(`${BASE}/subscriptions`);
  await p.getByRole("button", { name: "Add subscription" }).click();
  await p.getByLabel("Name", { exact: true }).fill(tag);
  await p.getByLabel("Amount", { exact: true }).fill("299");
  await p.getByRole("button", { name: "Save" }).click();
  await p.getByText(tag).first().waitFor({ timeout: 10_000 });
});
await step("every page renders without client errors", async () => {
  for (const path of ["/", "/transactions", "/platforms", "/analytics", "/analytics?view=calendar", "/compare", "/insights", "/budgets", "/subscriptions", "/goals", "/settings"]) {
    await p.goto(`${BASE}${path}`);
    await p.locator("h1").first().waitFor();
  }
  assert(errors.length === 0, errors.slice(0, 3).join(" | "));
});
await step("export is rate limited", async () => {
  let last = 200;
  for (let i = 0; i < 12 && last !== 429; i++) last = (await p.request.get(`${BASE}/api/export/transactions?from=2026-01-01&to=2026-01-02`)).status();
  assert(last === 429, `never limited (last ${last})`);
});

await browser.close();
for (const r of results) console.log(r.join("  "));
const failed = results.filter((r) => r[0] === "FAIL").length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
