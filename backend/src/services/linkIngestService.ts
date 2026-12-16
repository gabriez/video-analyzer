import crypto from "node:crypto";
import type Database from "better-sqlite3";

import { canonicalizeMediaUrl } from "../utils/urlCanonicalizer.js";

const MAX_USER_QUERY_LENGTH = 500;

export function sanitizeUserQuery(raw?: string): string | null {
  if (raw === undefined) {
    return null;
  }
  const cleaned = [...raw]
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join("")
    .trim();
  if (!cleaned) {
    return null;
  }
  if (cleaned.length > MAX_USER_QUERY_LENGTH) {
    throw new Error(`user_query exceeds maximum length of ${MAX_USER_QUERY_LENGTH} characters`);
  }
  return cleaned;
}

export type IngestLinkResult =
  | { httpStatus: 202; body: { link_id: string; status: "queued"; retried?: boolean } }
  | { httpStatus: 200; body: { link_id: string; status: string; deduplicated: true } }
  | { httpStatus: 400; body: { error: string } };

/**
 * Validates, canonicalizes, deduplicates, and queues a media URL for a given user.
 */
export function ingestUserLink(db: Database.Database, userId: string, rawUrl: string, userQuery?: string): IngestLinkResult {
  let sanitizedQuery: string | null = null;
  try {
    sanitizedQuery = sanitizeUserQuery(userQuery);
  } catch (err) {
    return { httpStatus: 400, body: { error: err instanceof Error ? err.message : "Invalid user_query" } };
  }

  let platform: string;
  let canonicalUrl: string;
  try {
    const canonicalized = canonicalizeMediaUrl(rawUrl);
    platform = canonicalized.platform;
    canonicalUrl = canonicalized.canonicalUrl;
  } catch (err) {
    return { httpStatus: 400, body: { error: err instanceof Error ? err.message : "Invalid URL" } };
  }

  const existing = db.prepare("SELECT id, status FROM analyzed_links WHERE user_id = ? AND canonical_url = ?").get(userId, canonicalUrl) as
    | { id: string; status: string }
    | undefined;

  if (existing) {
    if (existing.status === "failed") {
      db.prepare(
        `UPDATE analyzed_links
         SET status = 'queued', error_message = NULL, user_query = COALESCE(?, user_query), updated_at = datetime('now')
         WHERE id = ?`,
      ).run(sanitizedQuery, existing.id);

      return { httpStatus: 202, body: { link_id: existing.id, status: "queued", retried: true } };
    }

    return { httpStatus: 200, body: { link_id: existing.id, status: existing.status, deduplicated: true } };
  }

  const linkId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO analyzed_links (id, user_id, platform, canonical_url, user_query, status)
     VALUES (?, ?, ?, ?, ?, 'queued')`,
  ).run(linkId, userId, platform, canonicalUrl, sanitizedQuery);

  return { httpStatus: 202, body: { link_id: linkId, status: "queued" } };
}

export type RetryLinkResult =
  | { httpStatus: 202; body: { link_id: string; status: "queued"; retried: true } }
  | { httpStatus: 404 | 409; body: { error: string } };

/**
 * Re-queues a failed link owned by `userId`. Rejects non-failed links with 409.
 */
export function retryFailedLink(db: Database.Database, userId: string, linkId: string): RetryLinkResult {
  const existing = db.prepare("SELECT id, status FROM analyzed_links WHERE id = ? AND user_id = ?").get(linkId, userId) as
    | { id: string; status: string }
    | undefined;

  if (!existing) {
    return { httpStatus: 404, body: { error: "Link not found" } };
  }

  if (existing.status !== "failed") {
    return { httpStatus: 409, body: { error: "Only failed links can be retried" } };
  }

  db.prepare(
    `UPDATE analyzed_links
     SET status = 'queued', error_message = NULL, updated_at = datetime('now')
     WHERE id = ? AND user_id = ? AND status = 'failed'`,
  ).run(linkId, userId);

  return { httpStatus: 202, body: { link_id: linkId, status: "queued", retried: true } };
}
