/**
 * Gmail sync orchestration. Dependencies (Gmail API, token access, DB client) are injected so the
 * flow can be exercised against a fake mailbox in integration tests.
 *
 * Privacy: each message's text lives only inside `processMessage` and is dropped after extraction.
 * Persisted per message: the ledger row (id, outcome, parser, confidence, sender domain, date),
 * and either evidence on a transaction or a review-queue row with extracted fields (+ subject).
 * Writes use a privileged client and ALWAYS set/scope user_id explicitly.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { decide, bestMatch, type ExistingTxn } from "@/lib/gmail/match";
import { decodeMessage, type GmailMessage } from "@/lib/gmail/mime";
import { candidateQuery, extract, IGNORED_TYPES, primaryReference, type EvidenceType } from "@/lib/gmail/parse";
import { resolveMerchant, type AliasRule } from "@/lib/merchants/normalize";
import { dedupeKey } from "@/lib/transactions/dedupe";
import { parseLocalDate, toLocalISODate } from "@/lib/time/periods";

export interface GmailApi {
  listMessageIds(q: string, pageToken?: string): Promise<{ ids: string[]; nextPageToken?: string }>;
  getMessage(id: string): Promise<GmailMessage>;
  historyId(): Promise<string | null>;
}

export interface SyncContext {
  db: SupabaseClient;
  userId: string;
  connectionId: string;
  timezone: string;
  thresholds: { autoSave: number; review: number };
  api: GmailApi;
  now: Date;
  deadline: number; // epoch ms
  maxMessages?: number;
}

export interface SyncCounters {
  messages_scanned: number; messages_relevant: number; transactions_created: number;
  evidence_merged: number; sent_to_review: number; ignored: number;
}

export const INITIAL_DAYS = 90;
const OVERLAP_DAYS = 2;

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Purchase time: the written date if it is plausible (≤ 10 days before receipt), else when received. */
export function occurredAt(writtenDate: string | null, receivedAt: Date, tz: string): Date {
  if (!writtenDate) return receivedAt;
  const receivedLocal = toLocalISODate(receivedAt, tz);
  if (writtenDate === receivedLocal || writtenDate > receivedLocal || writtenDate < addDays(receivedLocal, -10)) return receivedAt;
  try {
    return new Date(parseLocalDate(writtenDate, tz).getTime() + 12 * 3_600_000); // noon local: date-only evidence
  } catch {
    return receivedAt;
  }
}

async function check<T>(p: PromiseLike<{ data: T; error: { code?: string; message?: string } | null }>, what: string): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(`${what} failed (${error.code ?? "db"})`);
  return data;
}

interface Refs {
  categoryBySlug: Map<string, string>;
  merchantBySlug: Map<string, { id: string; default_category_id: string | null }>;
  merchantSlugById: Map<string, string>;
  aliases: AliasRule[];
}

async function loadRefs(db: SupabaseClient, userId: string): Promise<Refs> {
  const [cats, merchants, aliases] = await Promise.all([
    check(db.from("categories").select("id, slug").eq("user_id", userId), "load categories"),
    check(db.from("merchants").select("id, slug, default_category_id").eq("user_id", userId), "load merchants"),
    check(db.from("merchant_aliases").select("merchant_id, pattern, match_type, priority").eq("user_id", userId), "load aliases"),
  ]);
  return {
    categoryBySlug: new Map((cats as { id: string; slug: string }[]).map((c) => [c.slug, c.id])),
    merchantBySlug: new Map((merchants as { id: string; slug: string; default_category_id: string | null }[]).map((m) => [m.slug, m])),
    merchantSlugById: new Map((merchants as { id: string; slug: string }[]).map((m) => [m.id, m.slug])),
    aliases: (aliases as { merchant_id: string; pattern: string; match_type: AliasRule["matchType"]; priority: number }[]).map((a) => ({ merchantId: a.merchant_id, pattern: a.pattern, matchType: a.match_type, priority: a.priority })),
  };
}

async function ensureMerchant(ctx: SyncContext, refs: Refs, name: string, slug: string, categorySlug: string | null): Promise<{ id: string; categoryId: string | null }> {
  const existing = refs.merchantBySlug.get(slug);
  if (existing) return { id: existing.id, categoryId: existing.default_category_id };
  const categoryId = categorySlug ? refs.categoryBySlug.get(categorySlug) ?? null : null;
  const { data, error } = await ctx.db.from("merchants")
    .upsert({ user_id: ctx.userId, name, slug, default_category_id: categoryId }, { onConflict: "user_id,slug", ignoreDuplicates: false })
    .select("id, default_category_id").single();
  if (error || !data) throw new Error(`create merchant failed (${error?.code ?? "db"})`);
  refs.merchantBySlug.set(slug, data);
  refs.merchantSlugById.set(data.id, slug);
  return { id: data.id, categoryId: data.default_category_id };
}

async function candidates(ctx: SyncContext, refs: Refs, amount: number, at: Date): Promise<ExistingTxn[]> {
  const from = new Date(at.getTime() - 72 * 3_600_000).toISOString();
  const to = new Date(at.getTime() + 72 * 3_600_000).toISOString();
  const rows = await check(ctx.db.from("transactions")
    .select("id, occurred_at, amount_paise, kind, merchant_id, reference, source, transaction_sources(source, evidence_type)")
    .eq("user_id", ctx.userId).eq("amount_paise", amount).gte("occurred_at", from).lte("occurred_at", to).limit(20), "load candidates");
  return (rows as { id: string; occurred_at: string; amount_paise: number; kind: ExistingTxn["kind"]; merchant_id: string | null; reference: string | null; source: ExistingTxn["source"]; transaction_sources: { source: string; evidence_type: EvidenceType }[] }[])
    .map((r) => ({
      id: r.id, occurredAt: new Date(r.occurred_at), amountPaise: Number(r.amount_paise), kind: r.kind,
      merchantKey: r.merchant_id ? refs.merchantSlugById.get(r.merchant_id) ?? r.merchant_id : null,
      reference: r.reference, source: r.source,
      evidence: (r.transaction_sources ?? []).filter((s) => s.source === "gmail").map((s) => s.evidence_type),
    }));
}

const TYPE_LABEL: Record<string, string> = {
  upi_alert: "UPI payment", card_alert: "Card payment", bank_debit: "Bank debit", order_confirmation: "Order",
  payment_confirmation: "Payment", receipt: "Receipt", refund: "Refund", pending: "Pending payment",
};

type Outcome = "ignored" | "transaction" | "merged" | "review" | "error";

/** Process one message end to end. The decoded email never leaves this function. */
export async function processMessage(ctx: SyncContext, refs: Refs, msg: GmailMessage, counters: SyncCounters): Promise<{ outcome: Outcome; parser: string; confidence: number | null; senderDomain: string; internalDate: Date | null }> {
  const email = decodeMessage(msg);
  const x = extract(email);
  const meta = { parser: x.type, confidence: x.confidence, senderDomain: email.senderDomain, internalDate: Number.isNaN(email.receivedAt.getTime()) ? null : email.receivedAt };
  const subject = email.subject;
  const fromAddress = email.fromAddress.slice(0, 320);
  // From here on only `x`, `subject` and `fromAddress` are used; the body text is not referenced again.

  const ignored = IGNORED_TYPES.has(x.type);
  if (!ignored) counters.messages_relevant++;
  const when = occurredAt(x.writtenDate, meta.internalDate ?? ctx.now, ctx.timezone);

  // Merchant: user aliases first, then platform rules.
  const resolution = x.merchantRaw ? resolveMerchant(x.merchantRaw, refs.aliases) : x.merchant;
  let merchantId: string | null = null, categoryId: string | null = null, merchantName: string | null = null;
  if (resolution.kind === "alias") {
    merchantId = resolution.merchantId;
    merchantName = null;
  } else if (resolution.kind === "platform" && !ignored) {
    const m = await ensureMerchant(ctx, refs, resolution.name, resolution.slug, resolution.category);
    merchantId = m.id; categoryId = m.categoryId; merchantName = resolution.name;
  } else if (resolution.kind === "fallback") merchantName = resolution.name;
  const merchantKey = merchantId ? refs.merchantSlugById.get(merchantId) ?? merchantId : resolution.kind === "fallback" ? resolution.slug : null;

  const match = !ignored && x.amountPaise && x.evidenceType
    ? bestMatch({ occurredAt: when, amountPaise: x.amountPaise, kind: x.kind, merchantKey, references: x.references, evidenceType: x.evidenceType }, await candidates(ctx, refs, x.amountPaise, when))
    : null;
  const d = decide({ ignored, ignoreReason: x.type, amountPaise: x.amountPaise, confidence: x.confidence, reasons: x.reasons, status: x.status }, match, ctx.thresholds);
  const reference = primaryReference(x.references);

  if (d.action === "ignore") { counters.ignored++; return { outcome: "ignored", ...meta }; }

  if (d.action === "merge") {
    await check(ctx.db.from("transaction_sources").insert({ user_id: ctx.userId, transaction_id: d.transactionId, source: "gmail", external_id: msg.id, evidence_type: x.evidenceType ?? "other", confidence: x.confidence }), "attach evidence");
    // Fill gaps on the existing transaction; never overwrite what the user set.
    const patch: Record<string, unknown> = {};
    // Bank-side references (12-digit UPI RRN) replace a merchant order id: later alerts quote the bank ref.
    const bankRef = x.references.upiRef;
    if (match && reference && (!match.txn.reference || (bankRef && !/^\d{12}$/.test(match.txn.reference)))) patch.reference = (bankRef ?? reference).slice(0, 120);
    if (x.status === "completed") patch.status = "completed"; // a debit alert confirms a pending payment
    if (Object.keys(patch).length) {
      let q = ctx.db.from("transactions").update(patch).eq("id", d.transactionId).eq("user_id", ctx.userId);
      if (patch.status) q = q.in("status", ["pending", "completed"]);
      await check(q, "update transaction");
    }
    counters.evidence_merged++;
    return { outcome: "merged", ...meta };
  }

  if (d.action === "create") {
    const description = (merchantName ?? x.merchantRaw ?? TYPE_LABEL[x.type] ?? "Gmail transaction").slice(0, 500);
    const txn = await check(ctx.db.from("transactions").insert({
      user_id: ctx.userId, occurred_at: when.toISOString(), description, amount_paise: x.amountPaise, kind: x.kind, status: d.status,
      category_id: categoryId, merchant_id: merchantId, reference: reference?.slice(0, 120) ?? null, source: "gmail",
      dedupe_key: dedupeKey(x.amountPaise!, toLocalISODate(when, ctx.timezone)), is_excluded: false, tags: [],
    }).select("id").single(), "create transaction") as { id: string };
    await check(ctx.db.from("transaction_sources").insert({ user_id: ctx.userId, transaction_id: txn.id, source: "gmail", external_id: msg.id, evidence_type: x.evidenceType ?? "other", confidence: x.confidence }), "attach evidence");
    counters.transactions_created++;
    return { outcome: "transaction", ...meta };
  }

  // review
  await check(ctx.db.from("transaction_review_queue").upsert({
    user_id: ctx.userId, source: "gmail", external_id: msg.id,
    extracted: {
      amount_paise: x.amountPaise, occurred_at: when.toISOString(), merchant_raw: x.merchantRaw?.slice(0, 120) ?? null, merchant_name: merchantName,
      reference, payment_method_hint: x.paymentHint, card_last4: x.cardLast4, kind: x.kind, status: x.status, evidence_type: x.evidenceType, email_type: x.type,
    },
    confidence: x.confidence, reasons: d.reasons.slice(0, 8),
    suggested_merchant_id: merchantId, suggested_category_id: categoryId, possible_duplicate_of: d.possibleDuplicateOf,
    email_from: fromAddress, email_subject: subject, email_received_at: meta.internalDate?.toISOString() ?? null,
  }, { onConflict: "user_id,source,external_id", ignoreDuplicates: true }), "queue for review");
  counters.sent_to_review++;
  return { outcome: "review", ...meta };
}

/** Message ids to look at: bounded query (initial: 90 days; later: since last sync minus overlap). */
async function collectIds(ctx: SyncContext, afterISO: string, limit: number): Promise<{ ids: string[]; complete: boolean }> {
  const ids: string[] = [];
  let page: string | undefined;
  do {
    const r = await ctx.api.listMessageIds(candidateQuery(afterISO), page);
    ids.push(...r.ids);
    page = r.nextPageToken;
  } while (page && ids.length < limit * 5 && Date.now() < ctx.deadline);
  return { ids, complete: !page };
}

async function unprocessed(ctx: SyncContext, ids: string[]): Promise<string[]> {
  const seen = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const rows = await check(ctx.db.from("gmail_processed_messages").select("gmail_message_id").eq("user_id", ctx.userId).in("gmail_message_id", ids.slice(i, i + 200)), "read ledger");
    for (const r of rows as { gmail_message_id: string }[]) seen.add(r.gmail_message_id);
  }
  return ids.filter((id) => !seen.has(id));
}

export interface SyncResult { status: "succeeded" | "partial" | "failed"; counters: SyncCounters; remaining: number; errors: { message_id: string; code: string }[] }

/**
 * Runs inside an already-created `gmail_sync_history` row (`syncId`). Resumable: every processed
 * message is checkpointed in the ledger, so a run cut short by the deadline continues next time.
 */
export async function runSyncCore(ctx: SyncContext, syncId: string, lastSyncedAt: Date | null, initialFrom: string | null): Promise<SyncResult> {
  const counters: SyncCounters = { messages_scanned: 0, messages_relevant: 0, transactions_created: 0, evidence_merged: 0, sent_to_review: 0, ignored: 0 };
  const errors: { message_id: string; code: string }[] = [];
  const max = ctx.maxMessages ?? 150;
  const after = lastSyncedAt
    ? addDays(toLocalISODate(lastSyncedAt, ctx.timezone), -OVERLAP_DAYS)
    : initialFrom ?? addDays(toLocalISODate(ctx.now, ctx.timezone), -INITIAL_DAYS);

  const refs = await loadRefs(ctx.db, ctx.userId);
  const { ids, complete } = await collectIds(ctx, after, max);
  const todo = (await unprocessed(ctx, ids)).reverse(); // oldest first, so evidence attaches in order
  let done = 0;
  for (const id of todo) {
    if (done >= max || Date.now() >= ctx.deadline) break;
    done++;
    counters.messages_scanned++;
    let row: { outcome: Outcome; parser: string | null; confidence: number | null; senderDomain: string | null; internalDate: Date | null };
    try {
      const msg = await ctx.api.getMessage(id);
      row = await processMessage(ctx, refs, msg, counters);
    } catch (e) {
      const code = e instanceof Error ? e.message.slice(0, 120) : "error";
      errors.push({ message_id: id, code });
      row = { outcome: "error", parser: null, confidence: null, senderDomain: null, internalDate: null };
    }
    await check(ctx.db.from("gmail_processed_messages").upsert({
      user_id: ctx.userId, gmail_message_id: id, sync_id: syncId, outcome: row.outcome, parser: row.parser,
      confidence: row.confidence, sender_domain: row.senderDomain?.slice(0, 253) ?? null, internal_date: row.internalDate?.toISOString() ?? null,
    }, { onConflict: "user_id,gmail_message_id" }), "write ledger");
  }
  const remaining = todo.length - done + (complete ? 0 : 1);
  const status = errors.length && errors.length === done && done > 0 ? "failed" : remaining > 0 || errors.length ? "partial" : "succeeded";
  return { status, counters, remaining, errors };
}
