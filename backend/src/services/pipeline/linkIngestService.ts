import crypto from "node:crypto";
import type { DataSource } from "typeorm";

import { AnalyzedLinkRepository } from "../../database/repositories/AnalyzedLinkRepository.js";
import { canonicalizeMediaUrl } from "../../utils/urlCanonicalizer.js";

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
export async function ingestUserLink(dataSource: DataSource, userId: string, rawUrl: string, userQuery?: string): Promise<IngestLinkResult> {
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

  const linkRepo = new AnalyzedLinkRepository(dataSource);
  const existing = await linkRepo.findByUserAndCanonicalUrl(userId, canonicalUrl);

  if (existing) {
    if (existing.status === "failed") {
      await linkRepo.requeueFailed(existing.id, sanitizedQuery);

      return { httpStatus: 202, body: { link_id: existing.id, status: "queued", retried: true } };
    }

    return { httpStatus: 200, body: { link_id: existing.id, status: existing.status, deduplicated: true } };
  }

  const linkId = crypto.randomUUID();
  await linkRepo.createQueuedLink({ id: linkId, userId, platform, canonicalUrl, userQuery: sanitizedQuery });

  return { httpStatus: 202, body: { link_id: linkId, status: "queued" } };
}

export type RetryLinkResult =
  | { httpStatus: 202; body: { link_id: string; status: "queued"; retried: true } }
  | { httpStatus: 404 | 409; body: { error: string } };

/**
 * Re-queues a failed link owned by `userId`. Rejects non-failed links with 409.
 */
export async function retryFailedLink(dataSource: DataSource, userId: string, linkId: string): Promise<RetryLinkResult> {
  const linkRepo = new AnalyzedLinkRepository(dataSource);
  const existing = await linkRepo.findByIdForUser(linkId, userId);

  if (!existing) {
    return { httpStatus: 404, body: { error: "Link not found" } };
  }

  if (existing.status !== "failed") {
    return { httpStatus: 409, body: { error: "Only failed links can be retried" } };
  }

  await linkRepo.requeueFailedForUser(linkId, userId);

  return { httpStatus: 202, body: { link_id: linkId, status: "queued", retried: true } };
}
