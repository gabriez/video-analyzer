import crypto from "node:crypto";
import type Database from "better-sqlite3";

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
export function generateTelegramLinkToken(
  db: Database.Database,
  userId: string,
  botUsername: string,
  ttlMinutes = 10,
): { token: string; deepLink: string; expiresAt: string } {
  if (!userId || !botUsername) {
    throw new Error("userId and botUsername are required");
  }

  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashToken(rawToken);
  const expiresAt = formatSqliteUtc(new Date(Date.now() + ttlMinutes * 60_000));

  db.prepare(
    `INSERT INTO telegram_link_tokens (token_hash, user_id, expires_at)
     VALUES (?, ?, ?)`,
  ).run(tokenHash, userId, expiresAt);

  return {
    token: rawToken,
    deepLink: `https://t.me/${botUsername}?start=${rawToken}`,
    expiresAt,
  };
}

export type VerifyTelegramTokenResult = { ok: true; userId: string } | { ok: false; reason: "invalid_or_expired" };

/**
 * Atomically verifies and consumes a Telegram OTP token inside a SQLite transaction,
 * then upserts the `telegram` row in `oauth_connections`.
 */
export function verifyAndConsumeToken(db: Database.Database, rawToken: string, telegramChatId: string): VerifyTelegramTokenResult {
  if (!rawToken || !telegramChatId) {
    return { ok: false, reason: "invalid_or_expired" };
  }

  const tokenHash = hashToken(rawToken);

  const runTx = db.transaction((): VerifyTelegramTokenResult => {
    const consumed = db
      .prepare(
        `UPDATE telegram_link_tokens
         SET used_at = datetime('now')
         WHERE token_hash = ?
           AND used_at IS NULL
           AND expires_at > datetime('now')
         RETURNING user_id`,
      )
      .get(tokenHash) as { user_id: string } | undefined;

    if (!consumed) {
      return { ok: false, reason: "invalid_or_expired" };
    }

    const connectionId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO oauth_connections (id, user_id, provider, external_id, encrypted_credentials, metadata_json, updated_at)
       VALUES (?, ?, 'telegram', ?, NULL, '{}', datetime('now'))
       ON CONFLICT(user_id, provider) DO UPDATE SET
         external_id = excluded.external_id,
         updated_at = datetime('now')`,
    ).run(connectionId, consumed.user_id, String(telegramChatId));

    return { ok: true, userId: consumed.user_id };
  });

  return runTx.immediate();
}
