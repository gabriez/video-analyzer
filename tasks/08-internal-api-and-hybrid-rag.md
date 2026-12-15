# Task 08: Internal n8n API, Dashboard Endpoints & Read-Only Hybrid RAG

## Objective

Implement the internal HTTP endpoints consumed by n8n, the Read-Only Hybrid RAG query engine (`vec0` + `FTS5` with Reciprocal Rank Fusion), and the paginated dashboard endpoints for the Next.js portal.

## Scope

1. **Internal n8n Endpoints (protected by `X-Internal-Service-Key`)**:
   - `POST /api/auth/telegram/verify`: consumes `{ token, telegram_chat_id }`, calls atomic OTP verification, and returns connected status for GitHub and Mega.
   - `POST /api/links/ingest`: consumes `{ telegram_chat_id, raw_url, user_query? }`. Resolves `user_id`, validates/sanitizes optional `user_query` (max 500 chars, strip control characters), canonicalizes URL, checks `analyzed_links` for duplicates:
     - If `completed` or `processing`/`queued`: return existing status without re-queuing.
     - If `failed`: allow re-queue (`UPDATE ... SET status = 'queued', error_message = NULL`) so `UNIQUE(user_id, canonical_url)` does not permanently block failed links.
     - Otherwise `INSERT` with `status = 'queued'` and return `202 Accepted`.
   - `POST /api/notes/query`: consumes `{ telegram_chat_id, question }`.
2. **Read-Only Hybrid RAG Service (`src/services/ragService.ts`)**:
   - Uses **only** `createReadOnlyDb()` (`readonly: true`).
   - Resolves `telegram_chat_id -> user_id`; rejects unlinked chats.
   - Embeds `question` (`float[768]`) and sanitizes `FTS5` query string.
   - Executes the RRF SQL query (`k = 60`) combining `note_chunks_vec` (cosine, `user_id` partition key, `k = 15`) and `note_chunks_fts` (BM25, `LIMIT 15`), returning top-5 chunks.
   - Injects top-5 chunks into `<context_notes>` XML tags in a Gemini synthesis prompt with **no tools / function calling** and **zero access** to GitHub/Mega credentials.
3. **Web Portal Dashboard Endpoints (protected by `requireUserAuth`)**:
   - `GET /api/links`: paginated list with filters (`platform`, `category`, `tag`, `status`, `search`).
   - `GET /api/links/:id`: link details + reconstructed Markdown preview from `note_chunks`.

## Acceptance Criteria & Verification

- Integration tests in `src/__tests__/rag.spec.ts` verifying strict `user_id` isolation (User A never sees User B's chunks), RRF ranking across lexical + vector matches, and `readonly: true` enforcement.
- API tests in `src/__tests__/api.spec.ts` covering all endpoints, auth rejections, and failed-link retry behavior.
