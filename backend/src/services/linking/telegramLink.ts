import crypto from "node:crypto";
import type { DataSource } from "typeorm";

import { TelegramLinkTokenRepository } from "../../database/repositories/TelegramLinkTokenRepository.js";

function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function formatSqliteUtc(date: Date): string {
  return date.toISOString().replace("T", " ").slice(0, 19);
}

/**
 * Generates a 32-byte base64url one-time token, stores its SHA-256 hash in `telegram_link_tokens`,
 * and returns the Telegram deep link URL (`https://t.me/<BOT_USERNAME>?start=<OTP_TOKEN>`).
 */
export async function generateTelegramLinkToken(
  dataSource: DataSource,
  userId: string,
  botUsername: string,
  ttlMinutes = 10,
): Promise<{ token: string; deepLink: string; expiresAt: string }> {
  if (!userId || !botUsername) {
    throw new Error("userId and botUsername are required");
  }

  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashToken(rawToken);
  const expiresAt = formatSqliteUtc(new Date(Date.now() + ttlMinutes * 60_000));

  const tokenRepo = new TelegramLinkTokenRepository(dataSource);
  await tokenRepo.createToken({ tokenHash, userId, expiresAt });

  return {
    token: rawToken,
    deepLink: `https://t.me/${botUsername}?start=${rawToken}`,
    expiresAt,
  };
}

export type VerifyTelegramTokenResult = { ok: true; userId: string } | { ok: false; reason: "invalid_or_expired" };

/**
 * Atomically verifies and consumes a Telegram OTP token inside a TypeORM transaction,
 * then upserts the `telegram` row in `oauth_connections`.
 */
export async function verifyAndConsumeToken(dataSource: DataSource, rawToken: string, telegramChatId: string): Promise<VerifyTelegramTokenResult> {
  if (!rawToken || !telegramChatId) {
    return { ok: false, reason: "invalid_or_expired" };
  }

  const tokenHash = hashToken(rawToken);
  const tokenRepo = new TelegramLinkTokenRepository(dataSource);
  return tokenRepo.consumeTokenAndLinkTelegram(tokenHash, telegramChatId);
}
