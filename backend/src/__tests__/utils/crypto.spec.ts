import crypto from "node:crypto";
import { describe, expect, it } from "vitest";

import { decryptSecret, encryptSecret } from "../../utils/crypto.js";

describe("AES-256-GCM Crypto Helper", () => {
  const validHexKey = crypto.randomBytes(32).toString("hex");
  const otherHexKey = crypto.randomBytes(32).toString("hex");

  it("should encrypt and decrypt a secret round-trip", () => {
    const plaintext = "gho_superSecretToken123!@#";
    const encrypted = encryptSecret(plaintext, validHexKey);

    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(encrypted.split(":")).toHaveLength(4);
    expect(decryptSecret(encrypted, validHexKey)).toBe(plaintext);
  });

  it("should produce unique IVs and ciphertexts per encryption call", () => {
    const plaintext = "identical-secret-value";
    const first = encryptSecret(plaintext, validHexKey);
    const second = encryptSecret(plaintext, validHexKey);

    expect(first).not.toBe(second);
    expect(first.split(":")[1]).not.toBe(second.split(":")[1]);
    expect(decryptSecret(first, validHexKey)).toBe(plaintext);
    expect(decryptSecret(second, validHexKey)).toBe(plaintext);
  });

  it("should reject tampered ciphertext or authTag", () => {
    const encrypted = encryptSecret("sensitive-payload", validHexKey);
    const parts = encrypted.split(":");

    // Tamper authTag
    const tamperedTag = Buffer.from(parts[2] ?? "", "base64url");
    tamperedTag[0] = (tamperedTag[0] ?? 0) ^ 0xff;
    const badTagPayload = [parts[0], parts[1], tamperedTag.toString("base64url"), parts[3]].join(":");
    expect(() => decryptSecret(badTagPayload, validHexKey)).toThrow();

    // Tamper ciphertext
    const tamperedCipher = Buffer.from(parts[3] ?? "", "base64url");
    tamperedCipher[0] = (tamperedCipher[0] ?? 0) ^ 0xff;
    const badCipherPayload = [parts[0], parts[1], parts[2], tamperedCipher.toString("base64url")].join(":");
    expect(() => decryptSecret(badCipherPayload, validHexKey)).toThrow();

    // Wrong key
    expect(() => decryptSecret(encrypted, otherHexKey)).toThrow();
  });

  it("should reject invalid key lengths or non-hex keys", () => {
    expect(() => encryptSecret("secret", "short-key")).toThrow();
    expect(() => encryptSecret("secret", "z".repeat(64))).toThrow();
    expect(() => decryptSecret("v1:aa:bb:cc", "short-key")).toThrow();
  });

  it("should reject malformed payload formats", () => {
    expect(() => decryptSecret("v2:abc:def:ghi", validHexKey)).toThrow();
    expect(() => decryptSecret("not-a-valid-payload", validHexKey)).toThrow();
    expect(() => decryptSecret("v1:short:short:data", validHexKey)).toThrow();
  });
});
