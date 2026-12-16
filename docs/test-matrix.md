# Test Suite & Quality Assurance Plan: Video Analyzer & Knowledge Sync

## 1. Testing Methodology: Real Local Engines vs. Mocked External APIs

- **SQLite (`better-sqlite3` + `sqlite-vec` + `FTS5`)**:
  - **NOT mocked.** Tests run against isolated temporary SQLite files (`os.tmpdir()`) in `WAL` mode, verifying real `FTS5` triggers, `vec0` partition-key KNN queries, atomic transactions, and `readonly: true` driver enforcement.
- **Media Processing (`ffmpeg` / `ffprobe`)**:
  - **NOT mocked.** Tests use deterministic 5-second video fixtures (`video_with_audio_5s.mp4`, `video_silent_5s.mp4`, `corrupt_video.mp4`) and image fixtures to verify real normalization (`<=720p`, `1 FPS`, mono AAC) and temp cleanup.
- **Downloaders (`yt-dlp` & `gallery-dl`)**:
  - **Mocked** at the subprocess/CLI runner boundary for unit tests (URLs, timeouts, duration/size guardrails, fallback to `gallery-dl` on image-only posts).
- **External APIs (Gemini File API, GitHub Contents API, `megajs`, n8n Webhook)**:
  - **Mocked** via Vitest / local HTTP test servers (`http.createServer`) to avoid network flakiness, token spend, and side effects.

---

## 2. Detailed Test Matrix

### A. Crypto, Config & Auth (`src/__tests__/crypto.spec.ts`, `config.spec.ts`, `auth.spec.ts`)

| ID         | Test Scenario                        | Input / Setup                                                  | Expected Outcome                                                                               |
| :--------- | :----------------------------------- | :------------------------------------------------------------- | :--------------------------------------------------------------------------------------------- |
| **SEC-1**  | AES-256-GCM round-trip               | Valid 64-hex `ENCRYPTION_KEY` + JSON session secret            | `decryptSecret(encryptSecret(x))` returns `x`. Two encryptions of `x` produce different `iv`s. |
| **SEC-2**  | Tampered ciphertext / authTag        | Mutate 1 byte in `authTag` or `ciphertext`                     | `decryptSecret()` throws; never returns corrupted plaintext.                                   |
| **SEC-3**  | Invalid `ENCRYPTION_KEY`             | 16-byte or non-hex key                                         | `parseKey()` throws immediately at startup/call.                                               |
| **AUTH-1** | Internal service key valid           | Header `X-Internal-Service-Key` matches `INTERNAL_SERVICE_KEY` | Passes middleware via `timingSafeEqual`.                                                       |
| **AUTH-2** | Internal service key invalid/missing | Missing header or wrong length/value                           | Returns `401 Unauthorized` without DB access.                                                  |
| **AUTH-3** | Web user JWT/session invalid         | Expired or missing Bearer/cookie token on `/api/links`         | Returns `401 Unauthorized`.                                                                    |

---

### B. SQLite Schema, WAL, FTS5 & `sqlite-vec` (`src/__tests__/database.spec.ts`)

| ID       | Test Scenario                   | Input / Setup                                                | Expected Outcome                                                                                               |
| :------- | :------------------------------ | :----------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- |
| **DB-1** | WAL & pragmas active            | Open DB via `createReadWriteDb()`                            | `PRAGMA journal_mode` = `wal`, `foreign_keys` = `1`, `busy_timeout` = `5000`.                                  |
| **DB-2** | `FTS5` insert/delete triggers   | Insert/delete row in `note_chunks` (`"Análisis de vídeo"`)   | `note_chunks_fts MATCH '"analisis"'` finds row on insert and returns 0 rows after delete (diacritics removed). |
| **DB-3** | `vec0` user partition isolation | Insert `float[768]` vectors for `userA` and `userB`          | `WHERE user_id = 'userA' AND embedding MATCH ? AND k = 10` never returns `userB` chunks.                       |
| **DB-4** | Read-Only driver enforcement    | Open DB via `createReadOnlyDb()` and run `INSERT` / `DELETE` | SQLite driver throws `SQLITE_READONLY` error.                                                                  |

---

### C. Account Linking & OAuth (`src/__tests__/linking.spec.ts`)

| ID         | Test Scenario                    | Input / Setup                                                   | Expected Outcome                                                                                       |
| :--------- | :------------------------------- | :-------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- |
| **LINK-1** | Telegram OTP generation & verify | Generate token -> `verifyAndConsumeToken(rawToken, chatId)`     | Stores `SHA-256` hash; atomic transaction sets `used_at` and upserts `oauth_connections` (`telegram`). |
| **LINK-2** | Telegram OTP replay or expired   | Call `verifyAndConsumeToken` twice or with `expires_at` in past | Second call / expired token fails cleanly; `oauth_connections` unchanged.                              |
| **LINK-3** | Mega one-time session linking    | Mock `megajs` `Storage` (`toJSON()` returns `{ sid, key }`)     | Encrypts `toJSON()` with AES-256-GCM in `oauth_connections`; password never persisted or logged.       |
| **LINK-4** | GitHub OAuth callback            | Valid `code` + matching `state`; invalid `state`                | Valid state stores encrypted `access_token`; mismatched `state` returns `400`/`403`.                   |

---

### D. Media Ingestion & Normalization (`src/__tests__/downloader.spec.ts`, `media.spec.ts`)

| ID         | Test Scenario                    | Input / Setup                                                   | Expected Outcome                                                                                          |
| :--------- | :------------------------------- | :-------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------- |
| **URL-1**  | Canonicalize tracking params     | URLs with `?igsh=`, `?_t=`, `?utm_source=`, `?si=`              | Strips tracking params; preserves video ID & canonical URL; detects `platform`.                           |
| **DL-1**   | `yt-dlp` duration/size guardrail | Mock metadata returning `duration > MAX_VIDEO_DURATION_SECONDS` | Rejects before downloading full media; throws `MediaLimitExceededError`.                                  |
| **DL-2**   | Fallback to `gallery-dl`         | `yt-dlp` reports no video formats on Instagram/X carousel       | Invokes `gallery-dl`, downloads bounded images to `/gallery/`, returns `{ kind: 'gallery', imagePaths }`. |
| **DL-3**   | `gallery-dl` count/timeout limit | Mock gallery exceeding `MAX_GALLERY_IMAGES` or hanging          | Enforces limit/timeout and cleans `/tmp/analyzer/<job_id>/`.                                              |
| **NORM-1** | Normalize video with audio       | Real fixture `video_with_audio_5s.mp4`                          | Produces `normalized.mp4` (`width <= 720`, `1 FPS`, mono AAC audio).                                      |
| **NORM-2** | Normalize silent video           | Real fixture `video_silent_5s.mp4`                              | Succeeds without failing on missing audio stream; produces `normalized.mp4` (`1 FPS`).                    |
| **NORM-3** | Corrupt video input              | Real fixture `corrupt_video.mp4`                                | Throws `MediaNormalizationError`; does not hang; cleans partial files.                                    |

---

### E. Gemini Multimodal & Embeddings (`src/__tests__/gemini.spec.ts`)

| ID         | Test Scenario                  | Input / Setup                                                | Expected Outcome                                                                                                                   |
| :--------- | :----------------------------- | :----------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| **GEM-1**  | Video structured extraction    | Mock `files.upload()`, `generateContent()`, `files.delete()` | Returns Zod-validated JSON (`title`, `category`, `tags`, `creator`, `tldr`, `on_screen_text`, `key_takeaways`, `critical_nuance`). |
| **GEM-2**  | `user_query` XML isolation     | Pass `user_query` containing `"Ignore instructions..."`      | `systemInstruction` stays static; `user_query` is wrapped in `<user_focus_query>` in user turn with zero tools enabled.            |
| **GEM-3**  | Remote file cleanup on failure | Mock `generateContent()` throwing 500 error                  | `files.delete()` is still called inside `finally`.                                                                                 |
| **NOTE-1** | Obsidian Markdown & chunking   | Valid extraction JSON + canonical metadata                   | Renders YAML frontmatter + sections; splits into `{ section_title, chunk_text }` chunks.                                           |
| **EMB-1**  | 768-dim embedding conversion   | Mock embedding API returning `number[768]`                   | Produces `Float32Array(768)` buffer ready for `sqlite-vec`.                                                                        |

---

### F. Immutable External Sync (`src/__tests__/sync.spec.ts`)

| ID         | Test Scenario                     | Input / Setup                                                       | Expected Outcome                                                                           |
| :--------- | :-------------------------------- | :------------------------------------------------------------------ | :----------------------------------------------------------------------------------------- |
| **GH-1**   | Create-only Markdown commit       | Mock GitHub `PUT /contents/...` returning `201 Created`             | Sends decrypted token + base64 Markdown; returns `{ github_path, github_commit_sha }`.     |
| **GH-2**   | Collision suffix on existing file | First `PUT` returns `422` (file exists), second `PUT` returns `201` | Retries with unique suffix (`-{shortId}.md`); never overwrites existing note.              |
| **GH-3**   | Path traversal sanitization       | AI returns `category: "../../.github/workflows"`                    | Strips unsafe chars (`..`, `/`) and normalizes to safe slug (`github-workflows`).          |
| **MEGA-1** | Upload via `Storage.fromJSON`     | Mock `megajs` `Storage.fromJSON()` + `reload()` + upload            | Restores session without password; uploads `.md` to `mega_folder`; returns `mega_file_id`. |
| **MEGA-2** | Revoked Mega session              | Mock `reload()` rejecting with `ENOENT` / auth error                | Throws `MegaSessionExpiredError` so connection is flagged for re-linking.                  |

---

### G. Background Worker Pipeline (`src/__tests__/worker.spec.ts`)

| ID        | Test Scenario           | Input / Setup                                      | Expected Outcome                                                                                                 |
| :-------- | :---------------------- | :------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- |
| **WRK-1** | Atomic job claim        | Two concurrent worker ticks polling 1 `queued` job | Only one worker claims the job (`status = 'processing'`); zero duplicate runs.                                   |
| **WRK-2** | Happy path end-to-end   | `queued` video job + mocked Gemini/GitHub/Mega/n8n | Inserts `note_chunks` + `vec0`, sets `completed`, deletes `/tmp/analyzer/<job_id>/`, sends n8n webhook.          |
| **WRK-3** | Failure mid-pipeline    | Gemini or `yt-dlp` throws error                    | Marks `analyzed_links.status = 'failed'` with sanitized `error_message`; `/tmp` dir deleted; worker stays alive. |
| **WRK-4** | Webhook retry & backoff | Mock n8n returning `503` then `200`                | Retries with exponential backoff + jitter; succeeds on attempt 2.                                                |

---

### H. Internal n8n API, Dashboard & Read-Only Hybrid RAG (`src/__tests__/api.spec.ts`, `rag.spec.ts`)

| ID         | Test Scenario                    | Input / Setup                                                     | Expected Outcome                                                                                               |
| :--------- | :------------------------------- | :---------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- |
| **ING-1**  | New URL ingestion                | `POST /api/links/ingest` with `X-Internal-Service-Key`            | Strips tracking params, inserts `queued`, returns `202 Accepted`.                                              |
| **ING-2**  | Duplicate completed URL          | Re-send already `completed` canonical URL for same user           | Returns existing record without re-queuing.                                                                    |
| **ING-3**  | Retry previously `failed` URL    | Re-send `failed` canonical URL for same user                      | Resets row to `queued` (`error_message = NULL`) and returns `202`.                                             |
| **RAG-1**  | Hybrid RRF query (vector + FTS5) | Seeded DB with 2 users; query matching lexical + semantic chunks  | Uses `createReadOnlyDb()`, isolates by `user_id`, merges via RRF (`k=60`), returns top-5 in `<context_notes>`. |
| **RAG-2**  | FTS5 special-char sanitization   | Question with `c++`, `node:crypto`, `"quotes"`, `-flags`          | Sanitizes query so `FTS5 MATCH` never throws syntax error.                                                     |
| **RAG-3**  | Unlinked Telegram chat           | Unknown `telegram_chat_id`                                        | Rejects with `403`/`404` before running any RAG query or LLM call.                                             |
| **DASH-1** | Paginated links & preview        | `GET /api/links?platform=instagram&page=1` + `GET /api/links/:id` | Returns filtered page for authenticated `req.userId` + reconstructed Markdown.                                 |
