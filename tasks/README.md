# Task Breakdown: Video Analyzer & Knowledge Sync Refactor

This plan outlines the development roadmap to evolve `video-analyzer` from a stateless Express/TypeORM/Speaches microservice into the event-driven Knowledge Sync & Read-Only RAG platform defined in `docs/new_architecture.md`, keeping Express + TypeScript + Vitest as the backend/worker core and adding a Next.js web portal.

---

## Key Architectural Decisions

- **SQLite Driver**: Migrate from legacy `sqlite3` + TypeORM to `better-sqlite3` + `sqlite-vec` for synchronous WAL performance, native `FTS5` + `vec0` support, and driver-level `readonly: true` isolation for RAG queries.
- **Multimodal AI**: Replace `speaches` (Whisper) + OpenRouter base64 frames with native Gemini File API (`files.upload` + Structured Outputs + 768-dim embeddings).
- **Secrets at Rest**: Encrypt GitHub OAuth tokens and serialized `megajs` sessions (`storage.toJSON()`) with `AES-256-GCM`; never store plaintext Mega passwords.

---

## Task Matrix Overview

| Task File                                       | Module / Area      | Description                                                                                                      |
| :---------------------------------------------- | :----------------- | :--------------------------------------------------------------------------------------------------------------- |
| `tasks/01-config-crypto-and-auth.md`            | Config & Security  | Zod env validation, `AES-256-GCM` secret helper, `X-Internal-Service-Key` middleware, and web auth.              |
| `tasks/02-sqlite-schema-fts-and-vec.md`         | Data Layer         | Migrate to `better-sqlite3` + `sqlite-vec`, WAL pragmas, DDL, `FTS5` triggers, `vec0`, and read-only factory.    |
| `tasks/03-account-linking-and-oauth.md`         | Identity & Linking | GitHub OAuth 2.0, `megajs` session serialization (`toJSON`), and Telegram OTP deep-link verification.            |
| `tasks/04-video-ingestion-and-normalization.md` | Media Ingestion    | URL canonicalization, `yt-dlp` guardrails (duration/size), and `ffmpeg` `1 FPS / 720p / mono` normalization.     |
| `tasks/05-gemini-multimodal-and-embeddings.md`  | AI & Indexing      | Gemini File API structured extraction, Obsidian Markdown builder, section chunking, and 768-dim embeddings.      |
| `tasks/06-immutable-sync-github-and-mega.md`    | External Sync      | Create-only GitHub Contents API (`PUT` with collision suffix) and `megajs` (`Storage.fromJSON`) upload.          |
| `tasks/07-background-worker-pipeline.md`        | Worker Process     | Refactor `src/worker.ts` to process `queued` jobs end-to-end, index chunks, clean `/tmp`, and notify n8n.        |
| `tasks/08-internal-api-and-hybrid-rag.md`       | HTTP API & RAG     | Internal n8n endpoints (`/auth/telegram/verify`, `/links/ingest`, `/notes/query` RRF read-only) & dashboard API. |
| `tasks/09-nextjs-portal-n8n-and-docker.md`      | Portal & Infra     | Next.js portal, n8n workflow JSONs, `docker-compose.yml` (no `speaches`), and SQLite hot `.backup` cron.         |
