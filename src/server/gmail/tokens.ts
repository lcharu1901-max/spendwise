import "server-only";
import { decryptSecret, encryptSecret, keyRingFromBase64, type KeyRing } from "@/lib/crypto/tokens";
import { gmailEnv } from "@/lib/env/server";

/** Tokens are bound to the user id (AAD) so a ciphertext moved to another row cannot be decrypted. */
const aad = (userId: string, kind: "refresh" | "access") => `gmail:${kind}:${userId}`;

let ring: KeyRing | undefined;
function keyRing(): KeyRing {
  if (!ring) {
    const env = gmailEnv();
    ring = keyRingFromBase64(env.TOKEN_ENCRYPTION_KEY, env.TOKEN_ENCRYPTION_KEY_PREVIOUS, env.TOKEN_ENCRYPTION_KEY_PREVIOUS ? 2 : 1);
  }
  return ring;
}

export const encryptToken = (userId: string, kind: "refresh" | "access", token: string) => encryptSecret(token, aad(userId, kind), keyRing());
export const decryptToken = (userId: string, kind: "refresh" | "access", payload: string) => decryptSecret(payload, aad(userId, kind), keyRing());
export const currentKeyVersion = () => keyRing().current.version;
