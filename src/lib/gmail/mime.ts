/**
 * Minimal Gmail API message decoding (format=full). Produces the text needed for extraction;
 * callers must drop it after extraction — email bodies are never stored.
 */
export interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: GmailPart[];
}
export interface GmailMessage {
  id: string;
  threadId?: string;
  internalDate?: string; // ms since epoch, as a string
  labelIds?: string[];
  payload?: GmailPart;
}

export interface DecodedEmail {
  id: string;
  from: string;        // raw From header
  fromAddress: string; // lower-case address
  senderDomain: string;
  subject: string;
  receivedAt: Date;
  text: string;        // plain text (HTML converted), whitespace-normalised, capped
}

const MAX_TEXT = 20_000;

export function decodeBase64Url(data: string): string {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rupee: "₹", "#8377": "₹", "#x20b9": "₹" };

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d|table)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      const k = e.toLowerCase();
      if (ENTITIES[k]) return ENTITIES[k]!;
      if (k.startsWith("#x")) return String.fromCodePoint(parseInt(k.slice(2), 16));
      if (k.startsWith("#")) return String.fromCodePoint(parseInt(k.slice(1), 10));
      return m;
    });
}

export function normaliseWhitespace(s: string): string {
  return s.replace(/[ \t ​]+/g, " ").replace(/\s*\n\s*/g, "\n").replace(/\n{2,}/g, "\n").trim();
}

function collect(part: GmailPart | undefined, out: { plain: string[]; html: string[] }) {
  if (!part) return;
  if (part.filename) return; // attachments are never read
  const data = part.body?.data;
  if (data && part.mimeType === "text/plain") out.plain.push(decodeBase64Url(data));
  else if (data && part.mimeType === "text/html") out.html.push(decodeBase64Url(data));
  for (const p of part.parts ?? []) collect(p, out);
}

export function header(part: GmailPart | undefined, name: string): string {
  return part?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
}

export function parseAddress(from: string): { address: string; domain: string } {
  const m = /<([^>]+)>/.exec(from);
  const address = (m ? m[1]! : from).trim().toLowerCase();
  const domain = address.includes("@") ? address.split("@").pop()!.replace(/[^a-z0-9.-]/g, "") : "";
  return { address, domain };
}

export function decodeMessage(msg: GmailMessage): DecodedEmail {
  const out = { plain: [] as string[], html: [] as string[] };
  collect(msg.payload, out);
  // Prefer HTML when present: many senders' text/plain part is a stub ("view in browser").
  const raw = out.html.length ? out.html.map(htmlToText).join("\n") : out.plain.join("\n");
  const from = header(msg.payload, "From");
  const { address, domain } = parseAddress(from);
  const dateHeader = header(msg.payload, "Date");
  const received = msg.internalDate ? new Date(Number(msg.internalDate)) : dateHeader ? new Date(dateHeader) : new Date(NaN);
  return {
    id: msg.id, from, fromAddress: address, senderDomain: domain,
    subject: header(msg.payload, "Subject").slice(0, 300),
    receivedAt: received,
    text: normaliseWhitespace(raw).slice(0, MAX_TEXT),
  };
}
