/**
 * Integration test: runs the real sync core against the LOCAL dev stack with a fake mailbox of
 * synthetic emails. Opt-in: SPENDWISE_IT=1 with .local-stack/env loaded (npm run test:it).
 */
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GmailMessage } from "@/lib/gmail/mime";
import { runSyncCore, type GmailApi } from "./sync-core";

const run = process.env.SPENDWISE_IT === "1";
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const msg = (id: string, from: string, subject: string, body: string, at: string): GmailMessage => ({
  id, internalDate: String(Date.parse(at)),
  payload: { mimeType: "text/plain", headers: [{ name: "From", value: from }, { name: "Subject", value: subject }], body: { data: b64(body) } },
});

describe.runIf(run)("gmail sync core (local stack)", () => {
  const db = run ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } }) : (null as unknown as ReturnType<typeof createClient>);
  const tag = Date.now().toString(36);
  let userId = "", connectionId = "";
  const now = new Date();
  const at = (minsAgo: number) => new Date(now.getTime() - minsAgo * 60_000).toISOString();
  const box: GmailMessage[] = [
    msg(`${tag}a`, "Swiggy <noreply@swiggy.in>", "Your Swiggy order is confirmed", "Order ID: 99887766554 Order Total ₹457.00 Paid via UPI", at(30)),
    msg(`${tag}b`, "HDFC Bank <alerts@hdfcbank.net>", "You have done a UPI txn", "Rs.457.00 has been debited from account 1234 to VPA swiggy@axisbank SWIGGY. UPI transaction reference number is 612398765432.", at(29)),
    msg(`${tag}c`, "Paytm <noreply@paytm.com>", "Payment successful", "You paid Rs 457.00 to Swiggy. UPI Ref No 612398765432", at(28)),
    msg(`${tag}d`, "HDFC Bank <alerts@hdfcbank.net>", "OTP for your transaction", "Your OTP is 445566 for Rs 999", at(20)),
    msg(`${tag}e`, "Alerts <alerts@hdfc-secure-alerts.com>", "Rs 3,333 debited", "Rs.3,333.00 has been debited from account 1234 to VPA x@ybl. UPI ref 655544433322", at(10)),
  ];
  const api: GmailApi = {
    listMessageIds: async () => ({ ids: box.map((m) => m.id).reverse() }),
    getMessage: async (id) => box.find((m) => m.id === id)!,
    historyId: async () => "1",
  };

  beforeAll(async () => {
    const { data } = await db.auth.admin.createUser({ email: `it-${tag}@spendwise.local`, password: `pw-${tag}-x1!`, email_confirm: true });
    userId = data.user!.id;
    const c = await db.from("gmail_connections").insert({ user_id: userId, google_email: "it@example.com", google_sub: tag, encrypted_refresh_token: "v1.x.y.z" }).select("id").single();
    connectionId = c.data!.id;
  });
  afterAll(async () => { if (userId) await db.auth.admin.deleteUser(userId); });

  async function sync() {
    const s = await db.from("gmail_sync_history").insert({ user_id: userId, connection_id: connectionId, trigger: "manual" }).select("id").single();
    const r = await runSyncCore({ db, userId, connectionId, timezone: "Asia/Kolkata", thresholds: { autoSave: 0.85, review: 0.4 }, api, now, deadline: Date.now() + 30_000 }, s.data!.id, null, null);
    await db.from("gmail_sync_history").update({ status: r.status, finished_at: new Date().toISOString() }).eq("id", s.data!.id);
    return r;
  }

  it("turns order + bank alert + payment notice into ONE transaction with three pieces of evidence", async () => {
    const r = await sync();
    expect(r.errors).toEqual([]);
    const txns = (await db.from("transactions").select("id, amount_paise, source, reference, merchant_id, transaction_sources(evidence_type)").eq("user_id", userId)).data!;
    expect(txns).toHaveLength(1);
    expect(txns[0]!.amount_paise).toBe(45700);
    expect(txns[0]!.transaction_sources.map((s: { evidence_type: string }) => s.evidence_type).sort()).toEqual(["order_confirmation", "payment_confirmation", "upi_alert"]);
    expect(r.counters).toMatchObject({ messages_scanned: 5, transactions_created: 1, evidence_merged: 2 });
  });

  it("ignores the OTP and sends the unknown sender to review instead of saving it", async () => {
    const q = (await db.from("transaction_review_queue").select("external_id, extracted, email_subject").eq("user_id", userId)).data!;
    expect(q.map((x) => x.external_id)).toEqual([`${tag}e`]);
    const ledger = (await db.from("gmail_processed_messages").select("gmail_message_id, outcome").eq("user_id", userId)).data!;
    expect(Object.fromEntries(ledger.map((l) => [l.gmail_message_id, l.outcome]))).toMatchObject({ [`${tag}d`]: "ignored", [`${tag}e`]: "review" });
    // Nothing resembling the email body is stored anywhere.
    const dump = JSON.stringify([q, ledger]);
    expect(dump).not.toContain("has been debited from account");
  });

  it("is idempotent: a second sync processes nothing new", async () => {
    const r = await sync();
    expect(r.counters.messages_scanned).toBe(0);
    expect((await db.from("transactions").select("id").eq("user_id", userId)).data).toHaveLength(1);
  });
});
