import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { decryptSecret, encryptSecret, keyRingFromBase64, needsReencryption } = await import("./tokens");

const k1 = randomBytes(32).toString("base64");
const k2 = randomBytes(32).toString("base64");

describe("token encryption", () => {
  it("round-trips and never leaks plaintext", () => {
    const ring = keyRingFromBase64(k1);
    const ct = encryptSecret("1//refresh-token", "user-a", ring);
    expect(ct).not.toContain("refresh");
    expect(decryptSecret(ct, "user-a", ring)).toBe("1//refresh-token");
    expect(encryptSecret("x", "user-a", ring)).not.toBe(encryptSecret("x", "user-a", ring)); // random IV
  });

  it("is bound to the user (AAD) and detects tampering", () => {
    const ring = keyRingFromBase64(k1);
    const ct = encryptSecret("secret", "user-a", ring);
    expect(() => decryptSecret(ct, "user-b", ring)).toThrow();
    const parts = ct.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptSecret(parts.join("."), "user-a", ring)).toThrow();
  });

  it("supports key rotation", () => {
    const old = keyRingFromBase64(k1, undefined, 1);
    const ct = encryptSecret("secret", "u", old);
    const rotated = keyRingFromBase64(k2, k1, 2);
    expect(decryptSecret(ct, "u", rotated)).toBe("secret");
    expect(needsReencryption(ct, rotated)).toBe(true);
  });
});
