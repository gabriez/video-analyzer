# Task 07: Background Worker Pipeline & n8n Webhook Delivery

## Objective

Refactor `src/worker.ts` to poll `queued` jobs from `analyzed_links`, execute the full multimodal + indexing + external sync pipeline, guarantee temp cleanup, and notify n8n on completion with exponential backoff.

## Scope

1. **Worker Queue Loop (`src/worker.ts`)**:
   - Atomically claim the oldest `queued` job (`UPDATE analyzed_links SET status = 'processing', updated_at = datetime('now') WHERE id = ... AND status = 'queued' RETURNING *`).
   - Execute pipeline steps:
     1. Download video (`downloader.ts`) -> `/tmp/analyzer/<job_id>/`
     2. Normalize with `ffmpeg` (`mediaNormalizer.ts`)
     3. Extract structured JSON via Gemini File API (`geminiService.ts`)
     4. Build Obsidian Markdown + chunks + 768-dim embeddings (`noteBuilder.ts`, `embeddingService.ts`)
     5. Insert `note_chunks` (triggers `FTS5`) and `note_chunks_vec` inside a single SQLite transaction
     6. Push to GitHub and Mega (`githubSync.ts`, `megaSync.ts`) if connected
     7. Update `analyzed_links` to `completed` with `title`, `category`, `tags_json`, `summary_tldr`, `github_path`, `github_commit_sha`, `mega_file_id`
   - On error: update `status = 'failed'` with `error_message` (never expose decrypted secrets in error logs).
   - In `finally`: always delete `/tmp/analyzer/<job_id>/`.
2. **Webhook Notification (`src/services/webhookService.ts`)**:
   - Resolve `telegram_chat_id` from `oauth_connections` (`provider = 'telegram'`).
   - Send `POST /webhook/analysis-completed` to n8n with `X-Internal-Service-Key` header and payload `{ telegram_chat_id, link_id, title, summary_tldr, github_path, github_commit_sha, status, error_message }`.
   - Retain exponential backoff + jitter on transient delivery failures.

## Acceptance Criteria & Verification

- Integration tests in `src/__tests__/worker.spec.ts` covering happy-path job completion, `/tmp` cleanup on failure, `failed` status persistence, and webhook delivery retries.
