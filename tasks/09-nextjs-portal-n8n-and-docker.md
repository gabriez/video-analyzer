# Task 09: Next.js Web Portal, n8n Workflows & Docker Compose

## Objective

Build the Next.js control plane UI, export the lightweight n8n Telegram workflows, and update Docker Compose infrastructure (removing `speaches`, adding `web` and `n8n`, and configuring hot SQLite backups).

## Scope

1. **Next.js Web Portal (`web/` or `web-api/` frontend)**:
   - Auth pages (register/login) backed by Express API.
   - Connections & Settings page:
     - Connect GitHub OAuth + select target repo.
     - Connect Mega (one-time email/password/folder form -> `megajs` `toJSON()`, clear form state).
     - Generate Telegram OTP Deep Link (`https://t.me/<BOT>?start=<OTP>`) + connection status badge.
   - Analyzed Links Dashboard:
     - Paginated table/cards with filters (`platform`, `category`, `tags`, `status`).
     - Direct link to GitHub commit/file + Markdown preview drawer.
2. **n8n Workflows (`n8n-workflows/`)**:
   - `Telegram_Inbound.json`: routes `/start <token>` -> `/api/auth/telegram/verify`, URLs -> `/api/links/ingest`, free text -> `/api/notes/query`.
   - `Analysis_Completed_Webhook.json`: receives `POST /webhook/analysis-completed` and sends formatted TL;DR + GitHub link to `telegram_chat_id`.
3. **Docker & Operations (`Dockerfile`, `docker-compose.yml`, `docker-compose.prod.yml`)**:
   - Remove `speaches` container.
   - Services on shared host volume (`./data:/app/data`): `api` (Express), `worker` (Node + `yt-dlp` + `gallery-dl` + `ffmpeg`), `web` (Next.js), and `n8n`.
   - Ensure `better-sqlite3` and `sqlite-vec` native binaries build cleanly on the container base image.
   - Add daily hot backup script/cron using `sqlite3 ./data/app.db ".backup './data/backups/app-$(date +%F).db'"` (never raw `cp` in WAL mode).

## Acceptance Criteria & Verification

- `docker compose config` validates cleanly.
- End-to-end smoke test: link Telegram via OTP, ingest a test URL, verify `analyzed_links` -> `completed`, verify GitHub/Mega mock or sandbox output, and query via `/api/notes/query`.
