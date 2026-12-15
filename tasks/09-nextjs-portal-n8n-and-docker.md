# Task 09: Next.js Web Portal, n8n Workflows & Docker Compose

## Objective

Build the Next.js control plane UI, export the lightweight n8n Telegram workflows, and update Docker Compose infrastructure (removing `speaches`, adding `web` and `n8n`, and configuring hot SQLite backups).

## Scope

1. **Next.js Web Portal (`web/`)**:
   - **Design System (Craft + Readwise blend)**:
     - Light theme (`mint-pink-accounts`: `#f6f7f5` / `#ffffff` / `#1f6b3a`) & Dark theme (`soot-pale-lime`: `#0f100f` / `#1e201d` / `#dafa9c`), `Schibsted Grotesk` + `JetBrains Mono`.
     - Soft organic radii (`18px` cards, `12px` inputs, pill filters), subtle shadows, and calm micro-animations (breathe dot on `processing`, smooth view/modal transitions).
   - **Auth First (`/login`, `/register`)**: Centered card with segmented toggle (sidebar hidden while unauthenticated).
   - **Obsidian-style Left Sidebar**: Navigation (`Bóveda`, `Conexiones`, recent notes), `+ Analizar enlace` modal trigger (`raw_url` + optional `user_query` <= 500 chars), Light/Dark toggle, and Sign Out.
   - **Vault List (`/`) & Dedicated Document Page (`/notes/[id]`)**:
     - Paginated filterable list (`platform`, `category`, `status`, search); clicking a completed item opens its dedicated Markdown document page (`/notes/[id]`) — do **not** show GitHub links or internal sync IDs (`github_commit_sha`, `mega_file_id`).
   - **Connections (`/connections`)**:
     - GitHub OAuth + target repo (`owner/vault`).
     - Mega Sync one-time form (`email`, `password`, `2FA`, `mega_folder`) with exact Spanish micro-copy: *"Tus credenciales se usan una sola vez para iniciar sesión; ni tu correo ni tu contraseña se guardan."*
     - Telegram OTP Deep Link generator + 10-minute countdown.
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
