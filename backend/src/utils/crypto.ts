import crypto from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const VERSION = "v1";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const HEX_KEY_REGEX = /^[0-9a-fA-F]{64}$/;

function parseHexKey(hexKey: string): Buffer {
  if (!HEX_KEY_REGEX.test(hexKey)) {
    throw new Error("Encryption key must be a 64-character hex string (32 bytes)");
  }
  const key = Buffer.from(hexKey, "hex");
  if (key.length !== KEY_BYTES) {
    throw new Error("Encryption key must decode to exactly 32 bytes");
  }
  return key;
}

/**
 * Encrypts plaintext using AES-256-GCM with a random 12-byte IV.
 * Output format: `v1:<iv>:<authTag>:<ciphertext>` (base64url encoded).
 */
export function encryptSecret(plaintext: string, hexKey: string): string {
  const key = parseHexKey(hexKey);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES });

  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${VERSION}:${iv.toString("base64url")}:${authTag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

/**
 * Decrypts a versioned AES-256-GCM payload (`v1:<iv>:<authTag>:<ciphertext>`).
 * Fails loudly on invalid key, malformed payload, or authentication tag mismatch.
 */
export function decryptSecret(payload: string, hexKey: string): string {
  const key = parseHexKey(hexKey);
  const parts = payload.split(":");

  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error("Malformed encrypted secret payload");
  }

  const [, ivB64, authTagB64, ciphertextB64] = parts;
  if (!ivB64 || !authTagB64 || ciphertextB64 === undefined) {
    throw new Error("Malformed encrypted secret payload");
  }

  const iv = Buffer.from(ivB64, "base64url");
  const authTag = Buffer.from(authTagB64, "base64url");
  const ciphertext = Buffer.from(ciphertextB64, "base64url");

  if (iv.length !== IV_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new Error("Malformed encrypted secret payload: invalid IV or authTag length");
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}
