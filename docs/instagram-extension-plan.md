# Instagram Saved Posts Chrome Extension Plan

## 1. Goal

Extend `video-analyzer` with a Manifest V3 Chrome extension (inspired by `social_extracter`) that periodically scrapes the user's Instagram saved posts (`/{username}/saved/all-posts/`) while Chrome is active and sends only post URLs to the `video-analyzer` backend for summarization and indexing.

## 2. Final Decisions

- **URLs only (no session cookies)**: The extension never reads, stores, or transmits Instagram cookies. The MV3 manifest omits the `cookies` permission.
- **Backend URL hardcoded at build time**: Configured via `PLASMO_PUBLIC_API_BASE_URL` during compilation. Users cannot override the backend URL in the popup.
- **No dedicated `check-known` endpoint**: The backend already deduplicates on `(user_id, canonical_url)` via `ingestUserLink`. The new batch endpoint returns per-item results plus `allDeduplicated`.
- **Mandatory user configuration**: Scanning cannot be enabled until the user logs into `video-analyzer`, enters `instagramUsername`, enables `autoSyncEnabled`, and sets `syncIntervalMinutes` (enforcing a hard minimum).
- **Mandatory rate limiting**: Enforced on both client (minimum interval, per-run cap, random jitter, persistent lock) and backend (per-`user_id` rate limit and max URLs per request).
- **Browser availability**: No background scraping occurs while Chrome is closed. When Chrome reopens, the pending alarm runs if `Date.now() - lastSyncAt >= syncIntervalMinutes * 60_000`.
- **Private use scope**: AI quota/backlog billing limits are out of scope for now; known Instagram ToS risks are accepted by the user.

## 3. Architecture Overview

```text
Instagram Web (user's active Chrome session)
   │  Content script (resilient CSS selector + jitter + login/checkpoint guard)
   ▼
Chrome Extension MV3 (Plasmo, no `cookies` permission, build-time API URL)
   │  @plasmohq/storage:
   │    - authToken (long-lived revocable extension token)
   │    - instagramUsername (required)
   │    - autoSyncEnabled (default false)
   │    - syncIntervalMinutes (hard minimum 30 min, default 120 min)
   │    - lastSyncAt (ISO timestamp gating next run)
   │    - syncLockUntil (timestamp lock preventing overlapping runs)
   │    - lastSyncResult (summary for popup UI)
   │
   │  POST /api/v1/links/ingest-batch  { urls: string[] }
   │  Authorization: Bearer <token>
   ▼
video-analyzer Backend (rate limited per user_id, max 20 URLs/request)
   │  Reuses ingestUserLink (canonicalization + dedup on (user_id, canonical_url))
   │  Returns { results[], queuedCount, deduplicatedCount, failedCount, allDeduplicated }
   ▼
Existing Pipeline Worker (yt-dlp / gallery-dl without cookies -> ffmpeg -> LLM -> SQLite/FTS/vec -> GitHub/Mega)
```

## 4. Incremental Sync & Edge Cases

### Why `allDeduplicated` instead of checking only the first item

Instagram's `saved/all-posts/` DOM does not expose a `saved_at` timestamp per post. If a user removes an old saved post and re-saves it, that post jumps to position #1. Checking only item #1 and stopping early would silently skip legitimately new posts in positions #2, #3, etc.

- `lastSyncAt` gates **when** the next scan may run (`Date.now() - lastSyncAt >= syncIntervalMinutes * 60_000`).
- Each batch (`BATCH_SIZE = 6`) is sent to `POST /api/v1/links/ingest-batch`.
- The extension stops paginating when **any** of these holds:
  1. Backend returns `allDeduplicated === true` (every URL in the batch already exists).
  2. Reaches `MAX_BATCHES_PER_RUN = 3` (max 18 URLs per cycle).
  3. Three consecutive scrolls yield no new unseen shortcodes.
  4. Login wall, captcha, or checkpoint is detected.
- Previously failed links are reported as `failed` and left for manual user retry via the existing `POST /api/v1/links/:id/retry` endpoint.

### Key Edge Cases

- **MV3 service worker suspension**: All state (`lastSyncAt`, `syncLockUntil`, `lastSyncResult`) lives in `@plasmohq/storage`, never in module-level globals.
- **Overlapping runs (alarm + manual click)**: Guarded by `syncLockUntil` with an expiration TTL (e.g., 5 minutes) so crashes cannot permanently deadlock sync.
- **24h JWT expiration**: Add a revocable long-lived extension token endpoint (or reuse `signUserToken` with explicit extension TTL/scope) so background sync does not fail daily with `401`.
- **Brittle selectors**: Drop `SAVED_POSTS_XPATH` from `social_extracter`; extract shortcodes with CSS selector `a[href*="/p/"], a[href*="/reel/"], a[href*="/tv/"]` and regex `/\/(p|reel|tv)\/([A-Za-z0-9_-]+)/`.
- **Tab cleanup**: Reuse an existing Instagram tab if present; otherwise open an inactive background tab and close it only if the extension created it.
- **Public vs private posts**: Without cookies, private or login-walled posts fail cleanly in `yt-dlp`/`gallery-dl` and are marked `failed`.

## 5. Extension Permissions (MV3)

- `permissions`: `alarms`, `storage`, `tabs` (explicitly NO `cookies`)
- `host_permissions`: `https://www.instagram.com/*`, plus the origin derived from `PLASMO_PUBLIC_API_BASE_URL`.

## 6. Hard Limits

- **Client**:
  - `MIN_SYNC_INTERVAL_MINUTES = 30` (default `120`)
  - `BATCH_SIZE = 6`
  - `MAX_BATCHES_PER_RUN = 3` (max 18 URLs per cycle)
  - Random jitter delay between scrolls (e.g., 1500–4500 ms)
  - `SYNC_LOCK_TTL_MS = 5 * 60_000`
- **Backend**:
  - `POST /api/v1/links/ingest-batch`: max 20 URLs per request
  - Per-`user_id` sliding-window rate limit (e.g., 10 requests per 15 min) returning `429 Too Many Requests` with `Retry-After`
  - Existing worker limits remain unchanged (`MAX_VIDEO_DURATION_SECONDS=600`, `MAX_VIDEO_SIZE_MB=150`, gallery max 20 files / 100 MB)

## 7. Chained Branch Implementation Phases

1. **Phase 1 — `feat/ig-ext-01-backend`** (off `feat/app-extension`):
   - `POST /api/v1/links/ingest-batch` reusing `ingestUserLink`, returning per-item status + counts + `allDeduplicated`.
   - Per-user rate limiter middleware for batch ingest.
   - `POST /api/v1/auth/extension-token` returning a long-lived JWT (or revocable token) scoped for the extension.
   - Update `CORS_ORIGIN` handling to support `chrome-extension://` origins cleanly when configured.
   - Vitest tests covering dedup, re-saved item edge case (`allDeduplicated: false`), max batch size, invalid URLs, rate limit `429`, and extension token auth.
2. **Phase 2 — `feat/ig-ext-02-extension-core`** (off `feat/ig-ext-01-backend`):
   - Add `extension/` package to `pnpm-workspace.yaml` (Plasmo MV3 + `@plasmohq/storage` + React + TS + Biome-compatible config).
   - Build-time hardcoded API base URL (`PLASMO_PUBLIC_API_BASE_URL`) and typed Bearer API client.
   - Resilient Instagram saved-posts scraper (CSS selector, shortcode extractor, login/checkpoint detection, jittered scroll).
   - Deterministic unit tests (Vitest) for URL/shortcode parsing, batching, and stop conditions.
3. **Phase 3 — `feat/ig-ext-03-orchestration`** (off `feat/ig-ext-02-extension-core`):
   - MV3 background service worker with `chrome.alarms`.
   - Persistent `lastSyncAt`, `syncLockUntil`, and `lastSyncResult` in `@plasmohq/storage`.
   - Clean background tab lifecycle (reuse existing or create/close inactive tab).
   - Stop conditions (`allDeduplicated`, `MAX_BATCHES_PER_RUN`, empty scrolls, auth/checkpoint wall, `401`/`429` handling).
   - Deterministic unit tests for lock, interval gate, and batch orchestration logic.
4. **Phase 4 — `feat/ig-ext-04-popup-ui`** (off `feat/ig-ext-03-orchestration`):
   - Popup UI: `video-analyzer` login (email/password -> extension token), logout.
   - Required `instagramUsername` input gating `autoSyncEnabled`.
   - `syncIntervalMinutes` input enforcing `MIN_SYNC_INTERVAL_MINUTES`.
   - Manual "Sync now" action, `lastSyncAt`, and last run status/errors.
   - Full validation pass (`pnpm run test:run`, `type-check`, `build`, `lint`, `format:check`).

## 8. Validation Pipeline

Per `RULES.md`, every phase must pass in order before committing:
1. `pnpm run test:run`
2. `pnpm run type-check` and `pnpm run build`
3. `pnpm run lint` and `pnpm run format:check`

No skipped tests and no bypassed hooks (`--no-verify` / `HUSKY=0` are forbidden).
