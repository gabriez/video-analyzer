# Task 02: SQLite Schema, WAL, FTS5 & `sqlite-vec`

## Objective

Replace legacy `sqlite3` + TypeORM with `better-sqlite3` + `sqlite-vec`, implementing the unified WAL database schema, full-text search (`FTS5`), vector indexing (`vec0`), and a driver-level read-only connection factory for RAG queries.

## Scope

1. **Dependencies**:
   - Install `better-sqlite3`, `@types/better-sqlite3`, and `sqlite-vec`.
   - Remove `sqlite3`, `@types/sqlite3`, `typeorm`, and `reflect-metadata` once repositories are migrated.
2. **Database Factories (`src/database/sqlite.ts`)**:
   - `createReadWriteDb(dbPath)`: opens `better-sqlite3`, loads `sqlite-vec` (`sqliteVec.load(db)`), and applies mandatory pragmas:
     - `PRAGMA journal_mode = WAL;`
     - `PRAGMA synchronous = NORMAL;`
     - `PRAGMA busy_timeout = 5000;`
     - `PRAGMA foreign_keys = ON;`
   - `createReadOnlyDb(dbPath)`: opens `new Database(dbPath, { readonly: true, fileMustExist: true })`, loads `sqlite-vec`, and sets `PRAGMA busy_timeout = 5000;`. Used exclusively by the Telegram/RAG query service.
3. **Schema & Migrations (`src/database/migrations/`)**:
   - `users` (`id`, `email`, `password_hash`, `created_at`)
   - `oauth_connections` (`id`, `user_id`, `provider` IN `('github', 'mega', 'telegram')`, `external_id`, `encrypted_credentials`, `metadata_json`, `UNIQUE(user_id, provider)`, `UNIQUE(provider, external_id)`)
   - `telegram_link_tokens` (`token_hash`, `user_id`, `expires_at`, `used_at`)
   - `analyzed_links` (`id`, `user_id`, `platform`, `canonical_url`, `user_query`, `creator`, `title`, `category`, `tags_json`, `summary_tldr`, `github_path`, `github_commit_sha`, `mega_file_id`, `status` IN `('queued','processing','completed','failed')`, `error_message`, `UNIQUE(user_id, canonical_url)`) + indexes
   - `note_chunks` (`id`, `link_id`, `user_id`, `section_title`, `chunk_text`)
   - `note_chunks_fts` (`fts5` with `unicode61 remove_diacritics 2` + `AFTER INSERT` / `AFTER DELETE` triggers)
   - `note_chunks_vec` (`vec0` with `chunk_id INTEGER PRIMARY KEY`, `user_id TEXT PARTITION KEY`, `embedding float[768] distance_metric=cosine`)

## Acceptance Criteria & Verification

- Integration tests in `src/__tests__/database.spec.ts` using a temp SQLite file verifying:
  - WAL mode and foreign keys are active.
  - `FTS5` triggers sync inserts/deletes from `note_chunks`.
  - `note_chunks_vec` inserts and cosine KNN queries filter strictly by `user_id` partition key.
  - `createReadOnlyDb` rejects `INSERT`/`UPDATE`/`DELETE` at the SQLite driver level.
