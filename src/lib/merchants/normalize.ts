/**
 * Merchant normalisation: map a raw bank / UPI / email description to a canonical
 * merchant ("UPI/DR/412345678901/SWIGGY LIMITED/YESB/swiggy@ybl" -> Swiggy).
 *
 * Order of resolution (first match wins):
 *   1. the user's own aliases (merchant_aliases), by priority then specificity
 *   2. built-in platform rules (this file), most specific first
 *   3. fallback: a readable name derived from the cleaned description
 *
 * Merchant, category and payment method stay separate: a rule suggests a default
 * category, never a payment method.
 */

export type CategorySlug =
  | "food-delivery" | "dining-out" | "groceries" | "shopping" | "travel-transport" | "fuel"
  | "entertainment" | "subscriptions" | "bills-utilities" | "health" | "education"
  | "personal-care" | "rent-housing" | "gifts-donations" | "fees-charges" | "other";

export interface PlatformRule {
  name: string;
  slug: string;
  category: CategorySlug;
  /** Regex sources matched case-insensitively against the raw description. */
  patterns: string[];
}

// Most specific rules first: "swiggy instamart" must win over "swiggy".
export const PLATFORM_RULES: PlatformRule[] = [
  { name: "Swiggy Instamart", slug: "swiggy-instamart", category: "groceries", patterns: ["instamart"] },
  { name: "Swiggy", slug: "swiggy", category: "food-delivery", patterns: ["swiggy", "bundl technologies"] },
  { name: "Zomato", slug: "zomato", category: "food-delivery", patterns: ["zomato", "eternal limited"] },
  { name: "EatSure", slug: "eatsure", category: "food-delivery", patterns: ["eatsure"] },
  { name: "Blinkit", slug: "blinkit", category: "groceries", patterns: ["blinkit", "grofers", "blink commerce"] },
  { name: "Zepto", slug: "zepto", category: "groceries", patterns: ["zepto", "kiranakart"] },
  { name: "BigBasket", slug: "bigbasket", category: "groceries", patterns: ["big ?basket", "supermarket grocery supplies"] },
  { name: "JioMart", slug: "jiomart", category: "groceries", patterns: ["jio ?mart"] },
  { name: "DMart", slug: "dmart", category: "groceries", patterns: ["d ?mart", "avenue supermarts"] },
  { name: "Amazon Prime", slug: "amazon-prime", category: "subscriptions", patterns: ["prime ?video", "amazon ?prime", "primevideo"] },
  { name: "Amazon", slug: "amazon", category: "shopping", patterns: ["amazon", "amzn"] },
  { name: "Flipkart", slug: "flipkart", category: "shopping", patterns: ["flipkart", "fkrt"] },
  { name: "Myntra", slug: "myntra", category: "shopping", patterns: ["myntra"] },
  { name: "Ajio", slug: "ajio", category: "shopping", patterns: ["ajio"] },
  { name: "Nykaa", slug: "nykaa", category: "personal-care", patterns: ["nykaa", "fsn e-?commerce"] },
  { name: "Meesho", slug: "meesho", category: "shopping", patterns: ["meesho"] },
  { name: "Tata CLiQ", slug: "tata-cliq", category: "shopping", patterns: ["tata ?cliq"] },
  { name: "Croma", slug: "croma", category: "shopping", patterns: ["croma"] },
  { name: "JioHotstar", slug: "jiohotstar", category: "subscriptions", patterns: ["hotstar", "disney ?\\+?"] },
  { name: "Netflix", slug: "netflix", category: "subscriptions", patterns: ["netflix"] },
  { name: "Spotify", slug: "spotify", category: "subscriptions", patterns: ["spotify"] },
  { name: "YouTube Premium", slug: "youtube-premium", category: "subscriptions", patterns: ["youtube ?premium", "youtube ?music", "google \\*?youtube"] },
  { name: "Apple", slug: "apple", category: "subscriptions", patterns: ["apple\\.com/bill", "apple services", "itunes"] },
  { name: "Audible", slug: "audible", category: "subscriptions", patterns: ["audible"] },
  { name: "BookMyShow", slug: "bookmyshow", category: "entertainment", patterns: ["bookmyshow", "bigtree entertainment"] },
  { name: "PVR INOX", slug: "pvr-inox", category: "entertainment", patterns: ["\\bpvr\\b", "\\binox\\b"] },
  { name: "Uber", slug: "uber", category: "travel-transport", patterns: ["\\buber\\b", "uber ?india"] },
  { name: "Ola", slug: "ola", category: "travel-transport", patterns: ["\\bola ?cabs\\b", "\\bolacabs\\b", "ani technologies", "^ola\\b", "[/*]ola\\b"] },
  { name: "Rapido", slug: "rapido", category: "travel-transport", patterns: ["rapido", "roppen transportation"] },
  { name: "IRCTC", slug: "irctc", category: "travel-transport", patterns: ["irctc"] },
  { name: "MakeMyTrip", slug: "makemytrip", category: "travel-transport", patterns: ["makemytrip", "\\bmmt\\b"] },
  { name: "Goibibo", slug: "goibibo", category: "travel-transport", patterns: ["goibibo"] },
  { name: "Cleartrip", slug: "cleartrip", category: "travel-transport", patterns: ["cleartrip"] },
  { name: "IndiGo", slug: "indigo", category: "travel-transport", patterns: ["indigo", "interglobe aviation"] },
  { name: "Air India", slug: "air-india", category: "travel-transport", patterns: ["air ?india"] },
  { name: "redBus", slug: "redbus", category: "travel-transport", patterns: ["redbus"] },
  { name: "Namma Metro", slug: "metro", category: "travel-transport", patterns: ["metro rail", "bmrcl", "dmrc"] },
  { name: "Indian Oil", slug: "indian-oil", category: "fuel", patterns: ["indian ?oil", "\\biocl?\\b"] },
  { name: "HP Petrol", slug: "hp-petrol", category: "fuel", patterns: ["hpcl", "hindustan petroleum", "hp petrol"] },
  { name: "Bharat Petroleum", slug: "bharat-petroleum", category: "fuel", patterns: ["bpcl", "bharat petroleum"] },
  { name: "Shell", slug: "shell", category: "fuel", patterns: ["\\bshell\\b"] },
  { name: "Airtel", slug: "airtel", category: "bills-utilities", patterns: ["airtel", "bharti hexacom"] },
  { name: "Jio", slug: "jio", category: "bills-utilities", patterns: ["reliance jio", "\\bjio ?(prepaid|postpaid|recharge|fiber)\\b", "^jio\\b"] },
  { name: "Vi", slug: "vi", category: "bills-utilities", patterns: ["vodafone ?idea", "\\bvi ?(prepaid|postpaid)\\b"] },
  { name: "Tata Play", slug: "tata-play", category: "bills-utilities", patterns: ["tata ?play", "tata ?sky"] },
  { name: "ACT Fibernet", slug: "act-fibernet", category: "bills-utilities", patterns: ["act ?fibernet", "atria convergence"] },
  { name: "BESCOM", slug: "bescom", category: "bills-utilities", patterns: ["bescom"] },
  { name: "Tata Power", slug: "tata-power", category: "bills-utilities", patterns: ["tata ?power"] },
  { name: "Apollo Pharmacy", slug: "apollo-pharmacy", category: "health", patterns: ["apollo"] },
  { name: "PharmEasy", slug: "pharmeasy", category: "health", patterns: ["pharmeasy"] },
  { name: "Tata 1mg", slug: "tata-1mg", category: "health", patterns: ["\\b1 ?mg\\b"] },
  { name: "Practo", slug: "practo", category: "health", patterns: ["practo"] },
  { name: "cult.fit", slug: "cult-fit", category: "health", patterns: ["cult\\.?fit", "curefit"] },
  { name: "Starbucks", slug: "starbucks", category: "dining-out", patterns: ["starbucks", "tata starbucks"] },
  { name: "Third Wave Coffee", slug: "third-wave-coffee", category: "dining-out", patterns: ["third ?wave"] },
  { name: "Blue Tokai", slug: "blue-tokai", category: "dining-out", patterns: ["blue ?tokai"] },
  { name: "Domino's", slug: "dominos", category: "food-delivery", patterns: ["domino", "jubilant foodworks"] },
  { name: "McDonald's", slug: "mcdonalds", category: "dining-out", patterns: ["mcdonald", "hardcastle restaurants"] },
  { name: "KFC", slug: "kfc", category: "dining-out", patterns: ["\\bkfc\\b"] },
  { name: "Udemy", slug: "udemy", category: "education", patterns: ["udemy"] },
  { name: "Coursera", slug: "coursera", category: "education", patterns: ["coursera"] },
];

const COMPILED = PLATFORM_RULES.map((r) => ({ rule: r, res: r.patterns.map((p) => new RegExp(p, "i")) }));

export function matchPlatform(raw: string): PlatformRule | null {
  const text = raw.toLowerCase();
  for (const { rule, res } of COMPILED) if (res.some((re) => re.test(text))) return rule;
  return null;
}

// ---------------------------------------------------------------------------
// User aliases
// ---------------------------------------------------------------------------
export type AliasMatchType = "exact" | "prefix" | "contains" | "regex";

export interface AliasRule {
  merchantId: string;
  pattern: string; // lower-case for non-regex (enforced by DB)
  matchType: AliasMatchType;
  priority: number;
}

const TYPE_ORDER: Record<AliasMatchType, number> = { exact: 0, prefix: 1, contains: 2, regex: 3 };

/** Returns the merchant id of the first matching alias, or null. Invalid regexes are skipped. */
export function matchAlias(raw: string, aliases: readonly AliasRule[]): string | null {
  const text = raw.toLowerCase().trim();
  const cleaned = cleanDescription(raw).toLowerCase();
  const sorted = [...aliases].sort(
    (a, b) => a.priority - b.priority || TYPE_ORDER[a.matchType] - TYPE_ORDER[b.matchType] || b.pattern.length - a.pattern.length,
  );
  for (const a of sorted) {
    const p = a.pattern;
    switch (a.matchType) {
      case "exact":
        if (text === p || cleaned === p) return a.merchantId;
        break;
      case "prefix":
        if (text.startsWith(p) || cleaned.startsWith(p)) return a.merchantId;
        break;
      case "contains":
        if (text.includes(p)) return a.merchantId;
        break;
      case "regex":
        try {
          if (p.length <= 200 && new RegExp(p, "i").test(raw)) return a.merchantId;
        } catch {
          /* invalid user regex: ignore */
        }
        break;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Cleaning + fallback names
// ---------------------------------------------------------------------------
const NOISE = new Set([
  "upi", "dr", "cr", "pos", "ecom", "imps", "neft", "rtgs", "ach", "nach", "mmt", "txn", "ref", "refno", "payment",
  "paid", "to", "via", "from", "by", "for", "the", "purchase", "debit", "credit", "card", "inr", "rs", "ltd",
  "limited", "pvt", "private", "llp", "india", "in", "co", "inc", "online", "order", "pay", "collect", "request",
  "transfer", "trf", "bil", "billpay", "autopay", "si", "mandate", "vpa", "net", "banking", "ib", "mob", "p2m", "p2a",
  "gpay", "phonepe", "paytm", "bhim", "razorpay", "payu", "ccavenue", "billdesk", "cashfree", "juspay",
]);
// IFSC bank prefixes that appear as standalone tokens in UPI strings.
const BANK_CODES = new Set([
  "yesb", "hdfc", "icic", "sbin", "utib", "kkbk", "pytm", "barb", "punb", "cnrb", "ubin", "idib", "indb", "fdrl",
  "idfb", "aubl", "rbl", "ratn", "ioba", "mahb", "cbin", "uco", "ucba", "psib", "jaka", "kvbl", "tmbl", "dbss",
]);

/** Strip reference numbers, rails (UPI/NEFT/POS), bank codes, VPAs and corporate suffixes. */
export function cleanDescription(raw: string): string {
  const tokens = raw
    .replace(/[^\p{L}\p{N}@.&'\s/*|_-]/gu, " ")
    .split(/[\s/*|_]+|-(?=\S)/)
    .map((t) => t.trim().replace(/^[.'&-]+|[.'&-]+$/g, ""))
    .filter(Boolean);
  const kept = tokens.filter((t) => {
    const l = t.toLowerCase();
    if (NOISE.has(l) || BANK_CODES.has(l)) return false;
    if (l.includes("@")) return false; // VPA / email
    if (/\d{4,}/.test(l)) return false; // references, card numbers, phone numbers
    if (/^\d+$/.test(l)) return false;
    if (/^[a-z]{4}0[a-z0-9]{6}$/i.test(l)) return false; // full IFSC
    if (l.length === 1 && !/\d/.test(l)) return false;
    return true;
  });
  return kept.join(" ").replace(/\s+/g, " ").trim();
}

const SMALL = new Set(["and", "of", "the", "&"]);
function titleCase(s: string): string {
  return s
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

/** A readable merchant name from an unrecognised description, or null if nothing meaningful remains. */
export function fallbackMerchantName(raw: string): string | null {
  const cleaned = cleanDescription(raw);
  if (!cleaned || !/\p{L}{2,}/u.test(cleaned)) return null;
  const words = cleaned.split(" ").slice(0, 4).join(" ");
  return titleCase(words).slice(0, 60).trim();
}

export function slugify(name: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return s || "merchant";
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
export type MerchantResolution =
  | { kind: "alias"; merchantId: string }
  | { kind: "platform"; name: string; slug: string; category: CategorySlug }
  | { kind: "fallback"; name: string; slug: string }
  | { kind: "none" };

export function resolveMerchant(raw: string, aliases: readonly AliasRule[] = []): MerchantResolution {
  if (!raw.trim()) return { kind: "none" };
  const aliasHit = matchAlias(raw, aliases);
  if (aliasHit) return { kind: "alias", merchantId: aliasHit };
  const rule = matchPlatform(raw);
  if (rule) return { kind: "platform", name: rule.name, slug: rule.slug, category: rule.category };
  const name = fallbackMerchantName(raw);
  return name ? { kind: "fallback", name, slug: slugify(name) } : { kind: "none" };
}

/** Payment rail hint from a description. A hint only; never overrides a user's choice. */
export function detectPaymentType(raw: string): "upi" | "credit_card" | "debit_card" | "net_banking" | null {
  const t = raw.toLowerCase();
  if (/\bupi\b|@[a-z]{2,}\b|\bvpa\b/.test(t)) return "upi";
  if (/credit card|\bcc\b/.test(t)) return "credit_card";
  if (/debit card|\bpos\b|\becom\b/.test(t)) return "debit_card";
  if (/\bneft\b|\bimps\b|\brtgs\b|net ?banking/.test(t)) return "net_banking";
  return null;
}
