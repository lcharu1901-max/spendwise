/**
 * Authenticated encryption for OAuth tokens at rest (AES-256-GCM).
 *
 * Format: "v<keyVersion>.<iv b64url>.<authTag b64url>.<ciphertext b64url>"
 * The user id is bound as additional authenticated data, so a ciphertext copied
 * onto another user's row fails to decrypt.
 */
import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export interface KeyRing {
  current: { version: number; key: Buffer };
  previous?: { version: number; key: Buffer };
}

export function keyRingFromBase64(current: string, previous?: string, currentVersion = 1): KeyRing {
  const k = Buffer.from(current, "base64");
  if (k.length !== 32) throw new Error("Encryption key must be 32 bytes");
  const ring: KeyRing = { current: { version: currentVersion, key: k } };
  if (previous) {
    const p = Buffer.from(previous, "base64");
    if (p.length !== 32) throw new Error("Previous encryption key must be 32 bytes");
    ring.previous = { version: currentVersion - 1, key: p };
  }
  return ring;
}

export function encryptSecret(plaintext: string, aad: string, ring: KeyRing): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", ring.current.key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v" + ring.current.version, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptSecret(payload: string, aad: string, ring: KeyRing): string {
  const parts = payload.split(".");
  if (parts.length !== 4 || !/^v\d+$/.test(parts[0]!)) throw new Error("Malformed encrypted payload");
  const version = Number(parts[0]!.slice(1));
  const key =
    version === ring.current.version ? ring.current.key :
    version === ring.previous?.version ? ring.previous.key : undefined;
  if (!key) throw new Error(`No key available for version ${version}`);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parts[1]!, "base64url"));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(parts[2]!, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(parts[3]!, "base64url")), decipher.final()]).toString("utf8");
}

export function needsReencryption(payload: string, ring: KeyRing): boolean {
  return !payload.startsWith(`v${ring.current.version}.`);
}
