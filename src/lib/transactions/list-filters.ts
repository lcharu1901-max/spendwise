/**
 * Transactions list filters, carried in the URL so views are shareable and survive reloads.
 * ?q=&from=YYYY-MM-DD&to=YYYY-MM-DD&category=<uuid|none>&merchant=<uuid>&pm=<uuid>&kind=&status=&source=&tag=&page=
 */
import { z } from "zod";
import { customRange, type PeriodContext, type Range } from "@/lib/time/periods";
import { TXN_KINDS, TXN_SOURCES, TXN_STATUSES } from "./schema";

export const PAGE_SIZE = 50;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuidOrNone = z.union([z.uuid(), z.literal("none")]);
const ok = <T extends z.ZodType>(s: T) => s.optional().catch(undefined);

const schema = z.object({
  q: ok(z.string().trim().max(100)),
  from: ok(isoDate),
  to: ok(isoDate),
  category: ok(uuidOrNone),
  merchant: ok(z.uuid()),
  pm: ok(z.uuid()),
  kind: ok(z.enum(TXN_KINDS)),
  status: ok(z.enum(TXN_STATUSES)),
  source: ok(z.enum(TXN_SOURCES)),
  tag: ok(z.string().trim().toLowerCase().max(30)),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export type ListFilters = z.output<typeof schema>;
type SearchParams = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function parseListFilters(params: SearchParams): ListFilters {
  const raw: Record<string, string | undefined> = {};
  for (const k of ["q", "from", "to", "category", "merchant", "pm", "kind", "status", "source", "tag", "page"]) {
    const v = first(params[k]);
    raw[k] = v === "" ? undefined : v;
  }
  return schema.parse(raw);
}

export function hasActiveFilters(f: ListFilters): boolean {
  return Boolean(f.q || f.from || f.to || f.category || f.merchant || f.pm || f.kind || f.status || f.source || f.tag);
}

/** Arguments for the filter_transactions / summarise_transactions SQL functions. */
export function toRpcArgs(f: ListFilters, ctx: PeriodContext): Record<string, unknown> {
  let range: Range | null = null;
  if (f.from || f.to) {
    try {
      range = customRange(ctx, f.from ?? "2000-01-01", f.to ?? "2100-12-31");
    } catch {
      range = null; // reversed / invalid range: ignore rather than error
    }
  }
  return {
    p_from: range?.start.toISOString() ?? null,
    p_to: range?.end.toISOString() ?? null,
    p_search: f.q ?? null,
    p_category_ids: f.category && f.category !== "none" ? [f.category] : null,
    p_uncategorised: f.category === "none",
    p_merchant_ids: f.merchant ? [f.merchant] : null,
    p_payment_method_ids: f.pm ? [f.pm] : null,
    p_kinds: f.kind ? [f.kind] : null,
    p_statuses: f.status ? [f.status] : null,
    p_sources: f.source ? [f.source] : null,
    p_tag: f.tag ?? null,
  };
}
