import { INSTAGRAM_BASE_URL, SAVED_POST_LINK_SELECTOR } from "../constants";
import type { AuthIssue, InstagramPostType, ScrapedPost } from "../types";

const POST_PATH_REGEX = /\/(p|reel|tv)\/([A-Za-z0-9_-]+)/;
const INSTAGRAM_USERNAME_REGEX = /^[A-Za-z0-9._]+$/;

/**
 * Extracts the post type and shortcode from an Instagram post path or URL.
 */
export function extractPostMatch(href: string): { type: InstagramPostType; shortcode: string } | null {
  if (!href) return null;
  const match = href.match(POST_PATH_REGEX);
  if (!match) return null;

  const type = match[1] as InstagramPostType;
  const shortcode = match[2];
  return { type, shortcode };
}

/**
 * Extracts only the Instagram shortcode from a post/reel/tv URL or path.
 */
export function extractShortcode(href: string): string | null {
  return extractPostMatch(href)?.shortcode ?? null;
}

/**
 * Builds a canonical Instagram post URL from a post type and shortcode.
 */
export function buildCanonicalPostUrl(type: string, shortcode: string): string {
  const normalizedType = type === "reel" || type === "tv" ? type : "p";
  const cleanShortcode = shortcode.trim();
  if (!cleanShortcode || !/^[A-Za-z0-9_-]+$/.test(cleanShortcode)) {
    throw new Error(`Invalid Instagram shortcode: ${shortcode}`);
  }
  return `${INSTAGRAM_BASE_URL}/${normalizedType}/${cleanShortcode}/`;
}

/**
 * Strips leading "@" and validates an Instagram handle.
 */
export function sanitizeInstagramUsername(username: string): string {
  const trimmed = username.trim().replace(/^@+/, "");
  if (!trimmed || !INSTAGRAM_USERNAME_REGEX.test(trimmed)) {
    throw new Error(`Invalid Instagram username: ${username}`);
  }
  return trimmed;
}

/**
 * Builds the saved posts URL for a given Instagram username.
 */
export function buildSavedPostsUrl(username: string): string {
  const sanitized = sanitizeInstagramUsername(username);
  return `${INSTAGRAM_BASE_URL}/${sanitized}/saved/all-posts/`;
}

/**
 * Extracts unique Instagram saved post links from a document using resilient CSS selectors.
 */
export function extractSavedPostsFromDocument(doc: Document): ScrapedPost[] {
  const anchors = doc.querySelectorAll<HTMLAnchorElement>(SAVED_POST_LINK_SELECTOR);
  const seen = new Set<string>();
  const posts: ScrapedPost[] = [];

  for (const anchor of anchors) {
    const href = anchor.getAttribute("href") ?? "";
    const parsed = extractPostMatch(href);
    if (!parsed || seen.has(parsed.shortcode)) continue;

    seen.add(parsed.shortcode);
    posts.push({
      shortcode: parsed.shortcode,
      type: parsed.type,
      url: buildCanonicalPostUrl(parsed.type, parsed.shortcode),
    });
  }

  return posts;
}

/**
 * Detects whether the current Instagram page is blocked by a login wall or security challenge.
 */
export function detectAuthOrChallenge(url: string, doc: Document): AuthIssue | null {
  const lowerUrl = url.toLowerCase();

  if (lowerUrl.includes("/challenge/") || lowerUrl.includes("/checkpoint/")) {
    return "challenge";
  }

  if (lowerUrl.includes("/accounts/login")) {
    return "login_required";
  }

  const hasChallengeDom = Boolean(
    doc.querySelector(
      'form[action*="challenge"], form[action*="checkpoint"], #challenge_form, [data-testid*="challenge"], iframe[src*="recaptcha"], iframe[src*="captcha"]',
    ),
  );
  if (hasChallengeDom) {
    return "challenge";
  }

  const hasLoginForm = Boolean(
    doc.querySelector('form#loginForm, form[action*="/accounts/login"]') ||
      (doc.querySelector('input[name="username"]') && doc.querySelector('input[name="password"]')),
  );
  if (hasLoginForm) {
    return "login_required";
  }

  return null;
}

/**
 * Selects up to `batchSize` posts whose shortcodes have not been seen yet.
 */
export function chunkUnseenPosts(posts: ScrapedPost[], seenIds: Set<string>, batchSize: number): ScrapedPost[] {
  if (batchSize <= 0) return [];

  const batch: ScrapedPost[] = [];
  const batchSeen = new Set<string>();

  for (const post of posts) {
    if (seenIds.has(post.shortcode) || batchSeen.has(post.shortcode)) continue;

    batchSeen.add(post.shortcode);
    batch.push(post);
    if (batch.length >= batchSize) break;
  }

  return batch;
}
