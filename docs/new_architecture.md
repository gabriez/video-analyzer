# Arquitectura del Sistema: Video Analyzer & Knowledge Sync

## 1. Visión General

Sistema orientado a eventos para la ingesta, análisis multimodal y almacenamiento inmutable de contenido audiovisual (TikTok, Instagram, YouTube, X) enviado a través de Telegram. El sistema transforma enlaces multimedia en notas estructuradas en Markdown (compatibles con Obsidian), las sincroniza con GitHub y Mega Sync, y permite consultarlas en lenguaje natural mediante búsqueda híbrida (vectorial + léxica) bajo una política estricta de **solo lectura** desde Telegram.

### Principios de Diseño

- **Procesamiento Multimodal Nativo:** En lugar de fragmentar videos en decenas de imágenes estáticas y transcripciones aisladas, se normaliza el contenedor `.mp4` con `ffmpeg` (1 FPS, resolución optimizada, audio mono) y se ingiere de forma nativa mediante la File API de Gemini.
- **Desacoplamiento de Colas:** n8n actúa exclusivamente como enrutador ligero de webhooks y mensajería de Telegram; la descarga y el análisis pesado ocurren en un Worker asíncrono para evitar bloqueos y timeouts.
- **Almacenamiento Unificado (`SQLite`):** Un único motor embebido en modo `WAL` gestiona identidad, historial, índices de texto completo (`FTS5`) y embeddings (`sqlite-vec`).
- **Política Zero-Mutation en Telegram:** El bot de Telegram tiene capacidades de extracción y síntesis sobre notas existentes, pero carece por completo de permisos o endpoints para editar o eliminar archivos en GitHub, Mega o la base de datos.

---

## 2. Diagrama de Arquitectura

```
+-------------------+       Deep Link (?start=OTP)       +-----------------------------------+
|  Usuario (Web)    | ---------------------------------> |  Portal Web & API (Next.js / Go)  |
|  - GitHub OAuth   |                                    |  - Auth & Cifrado AES-256-GCM     |
|  - Mega Sync      | <--------------------------------- |  - Dashboard de Enlaces           |
|  - Link Telegram  |       Historial / Vista Previa     |  - Endpoint RAG Read-Only         |
+-------------------+                                    +-----------------------------------+
                                                                   |               ^
                                                                   | SQL (WAL)     | HTTP Interno
                                                                   v               |
+-------------------+       Webhook Mensaje / URL        +-----------------------------------+
|   Telegram Bot    | ---------------------------------> |         n8n (Orquestador)         |
|  - Envía enlaces  | <--------------------------------- |  - Valida /start <otp_token>      |
|  - Hace preguntas |       Acuse / Respuesta Final      |  - Encola URLs -> /api/links      |
+-------------------+                                    |  - Consulta RAG -> /api/notes/ask |
                                                         +-----------------------------------+
                                                                   |               ^
                                                          Encola   |               | Webhook
                                                          Trabajo  v               | Finalizado
                                                         +-----------------------------------+
                                                         |   SQLite (app.db - Modo WAL)      |
                                                         |  - users / oauth_connections      |
                                                         |  - analyzed_links (Cola + Meta)   |
                                                         |  - note_chunks + FTS5 + vec0      |
                                                         +-----------------------------------+
                                                                   ^
                                                                   | Polling (queued)
                                                                   v
                                                         +-----------------------------------+
                                                         |    Multimedia & AI Worker         |
                                                         |  1. yt-dlp -> .mp4 temporal       |
                                                         |  2. ffmpeg -> 1 FPS / 720p / Mono |
                                                         |  3. Gemini File API -> JSON       |
                                                         |  4. Gemini Embedding -> float[768]|
                                                         |  5. Push GitHub + Mega Sync       |
                                                         +-----------------------------------+
                                                                   |               |
                                                     Create Only   |               | Upload Backup
                                                                   v               v
                                                         +---------------+ +---------------+
                                                         |  GitHub Repo  | |   Mega Sync   |
                                                         | (Obsidian .md)| | (Vault/Media) |
                                                         +---------------+ +---------------+
```

---

## 3. Componentes del Sistema

### 3.1. Portal Web y API Central (Control Plane)

Responsable de la gestión de identidad, vinculación de cuentas externas, exposición de endpoints internos para n8n y visualización del historial.

- **Integración con GitHub:** Flujo OAuth 2.0 (o GitHub App) con permisos acotados al repositorio destino del usuario. El `access_token` se almacena cifrado en reposo mediante **AES-256-GCM**.
- **Integración con Mega Sync:** Vinculación mediante credenciales/token de sesión de Mega cifrados con AES-256-GCM y configuración de la carpeta destino dentro de la nube.
- **Vinculación Segura con Telegram (Token de un solo uso):**
  1. El usuario solicita vincular Telegram desde su perfil web.
  2. La API genera un token criptográfico aleatorio (`32 bytes` en `base64url`), almacena su hash `SHA-256` en `telegram_link_tokens` con expiración de **10 minutos** y estado pendiente.
  3. Se presenta al usuario el enlace directo: `https://t.me/<BOT_USERNAME>?start=<OTP_TOKEN>`.
  4. Al iniciar el bot, n8n envía el token a `POST /api/auth/telegram/verify`. El backend verifica validez y expiración, marca el token como consumido (`used_at`) en una transacción atómica y registra el `telegram_chat_id`.
- **Dashboard de Enlaces Analizados:** Interfaz paginada con filtros por plataforma, categoría, etiquetas y estado (`queued`, `processing`, `completed`, `failed`), con acceso directo al archivo en GitHub y vista previa del resumen generado.

### 3.2. Orquestador en n8n

Ejecuta flujos ligeros basados en eventos sin procesar archivos multimedia en memoria:

1. **Flujo `Telegram_Inbound`:**
   - **Ruta A (`/start <token>`):** Invoca `POST /api/auth/telegram/verify`. Responde confirmando el estado de conexión con GitHub y Mega.
   - **Ruta B (Mensaje contiene URL):** Invoca `POST /api/links/ingest` con `{ telegram_chat_id, raw_url }`. El backend limpia parámetros de rastreo (`?igsh=`, `?_t=`, `utm_*`), valida deduplicación por usuario e inserta el trabajo en estado `queued`. n8n responde inmediatamente al usuario: _"Enlace recibido y en cola de análisis"_.
   - **Ruta C (Texto libre / Pregunta):** Invoca `POST /api/notes/query` (solo lectura) y devuelve la respuesta sintetizada al chat.
2. **Flujo `Analysis_Completed_Webhook`:**
   - Recibe la notificación del Worker cuando un análisis finaliza (`POST /webhook/analysis-completed`) y envía al `telegram_chat_id` el título, resumen ejecutivo (TL;DR) y el enlace al commit en GitHub.

### 3.3. Worker de Procesamiento Multimedia e IA

Proceso en segundo plano que consume registros en estado `queued` desde SQLite:

1. **Descarga:** Obtiene el video usando `yt-dlp` en un directorio temporal aislado (`/tmp/analyzer/<job_id>/`).
2. **Normalización con `ffmpeg`:** Reduce el tamaño del archivo manteniendo sincronización audio-visual nativa:

   ```bash
   ffmpeg -i input.mp4 \
     -vf "scale='min(720,iw)':-2,fps=1" \
     -c:v libx264 -crf 28 -preset veryfast \
     -c:a aac -b:a 64k -ac 1 \
     normalized.mp4
   ```
3. **Extracción Estructurada (Gemini File API):**
   - Sube `normalized.mp4` mediante `files.upload()`.
   - Ejecuta inferencia con `response_schema` (Structured Outputs) extrayendo: `title`, `category`, `tags`, `creator`, `tldr`, `on_screen_text`, `key_takeaways` y `critical_nuance`.
   - Elimina el archivo remoto (`files.delete()`) y el directorio temporal local en un bloque `finally`.
4. **Indexación Semántica y Léxica:**
   - Divide la nota Markdown resultante en fragmentos por sección (`## Sinopsis`, `## Puntos Clave`, `## Texto en Pantalla`).
   - Genera embeddings de 768 dimensiones (`text-embedding-004` / `gemini-embedding-001`) y los inserta junto al texto en `note_chunks` y `note_chunks_vec`.
5. **Persistencia Externa Inmutable:**
   - Crea un archivo nuevo en GitHub (`PUT /repos/{owner}/{repo}/contents/{category}/{slug}.md`). Si el archivo ya existe, añade un sufijo único en lugar de sobrescribir.
   - Sube el `.md` (y opcionalmente el video comprimido) a la carpeta configurada en Mega Sync.

---

## 4. Modelo de Datos (SQLite + `sqlite-vec` + `FTS5`)

### Pragmas Obligatorios en Cada Conexión

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;
```

### Esquema DDL

```sql
-- Usuarios de la plataforma
CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Conexiones externas (GitHub, Mega, Telegram)
CREATE TABLE oauth_connections (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('github', 'mega', 'telegram')),
    external_id TEXT NOT NULL,         -- github_user_id, mega_email, telegram_chat_id
    encrypted_credentials TEXT,        -- Cifrado AES-256-GCM (NULL para Telegram)
    metadata_json TEXT,                -- Ej: {"repo": "owner/vault", "mega_folder": "/Obsidian"}
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, provider),
    UNIQUE(provider, external_id)
);

-- Tokens de un solo uso para vincular Telegram vía Deep Link
CREATE TABLE telegram_link_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Registro maestro de enlaces analizados y cola de trabajos
CREATE TABLE analyzed_links (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    canonical_url TEXT NOT NULL,
    creator TEXT,
    title TEXT,
    category TEXT,
    tags_json TEXT,
    summary_tldr TEXT,
    github_path TEXT,
    github_commit_sha TEXT,
    mega_file_id TEXT,
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, canonical_url)
);

CREATE INDEX idx_analyzed_links_status ON analyzed_links(status, created_at);
CREATE INDEX idx_analyzed_links_user ON analyzed_links(user_id, created_at DESC);

-- Fragmentos de notas para recuperación RAG
CREATE TABLE note_chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    link_id TEXT NOT NULL REFERENCES analyzed_links(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    section_title TEXT,
    chunk_text TEXT NOT NULL
);

-- Índice léxico Full-Text Search (FTS5)
CREATE VIRTUAL TABLE note_chunks_fts USING fts5(
    section_title,
    chunk_text,
    content='note_chunks',
    content_rowid='id',
    tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER note_chunks_ai AFTER INSERT ON note_chunks BEGIN
    INSERT INTO note_chunks_fts(rowid, section_title, chunk_text)
    VALUES (new.id, new.section_title, new.chunk_text);
END;

CREATE TRIGGER note_chunks_ad AFTER DELETE ON note_chunks BEGIN
    INSERT INTO note_chunks_fts(note_chunks_fts, rowid, section_title, chunk_text)
    VALUES ('delete', old.id, old.section_title, old.chunk_text);
END;

-- Índice vectorial particionado por usuario (sqlite-vec)
CREATE VIRTUAL TABLE note_chunks_vec USING vec0(
    chunk_id INTEGER PRIMARY KEY,
    user_id TEXT PARTITION KEY,
    embedding float[768] distance_metric=cosine
);
```

---

## 5. Motor de Consulta Read-Only (RAG Híbrido)

Cuando un usuario envía una consulta en lenguaje natural desde Telegram:

1. **Resolución de Identidad:** El backend resuelve `telegram_chat_id -> user_id` desde `oauth_connections`. Si no existe vinculación, rechaza la petición.
2. **Vectorización de la Consulta:** Se genera el embedding de la pregunta (`float[768]`) y se sanitiza el texto para consulta `FTS5`.
3. **Fusión de Ranking Recíproco (RRF):** Se ejecuta una consulta híbrida que combina similitud coseno (`vec0`) y coincidencia exacta (`BM25` en `FTS5`), aislando estrictamente por `user_id`:

```sql
WITH vec_matches AS (
    SELECT
        chunk_id,
        row_number() OVER (ORDER BY distance) AS rank_vec
    FROM note_chunks_vec
    WHERE user_id = :user_id
      AND embedding MATCH :query_embedding
      AND k = 15
),
fts_matches AS (
    SELECT
        nc.id AS chunk_id,
        row_number() OVER (ORDER BY bm25(note_chunks_fts)) AS rank_fts
    FROM note_chunks_fts
    JOIN note_chunks nc ON nc.id = note_chunks_fts.rowid
    WHERE nc.user_id = :user_id
      AND note_chunks_fts MATCH :fts_query
    LIMIT 15
),
combined AS (
    SELECT
        COALESCE(v.chunk_id, f.chunk_id) AS chunk_id,
        COALESCE(1.0 / (60 + v.rank_vec), 0.0) +
        COALESCE(1.0 / (60 + f.rank_fts), 0.0) AS rrf_score
    FROM vec_matches v
    FULL OUTER JOIN fts_matches f ON v.chunk_id = f.chunk_id
)
SELECT
    al.title,
    al.creator,
    al.canonical_url,
    al.github_path,
    nc.section_title,
    nc.chunk_text,
    c.rrf_score
FROM combined c
JOIN note_chunks nc ON nc.id = c.chunk_id
JOIN analyzed_links al ON al.id = nc.link_id
ORDER BY c.rrf_score DESC
LIMIT 5;
```

4. **Síntesis Restringida:** Los top-5 fragmentos recuperados se inyectan dentro de etiquetas XML (`<context_notes>`) en un prompt de sistema sin herramientas (_function calling_) ni acceso a tokens de GitHub/Mega. El modelo responde citando únicamente las notas recuperadas.

---

## 6. Seguridad y Operación Local

### Controles de Seguridad

- **Aislamiento de Credenciales:** Los endpoints invocados por n8n (`/api/auth/telegram/verify`, `/api/links/ingest`, `/api/notes/query`) se autentican mediante una cabecera interna `X-Internal-Service-Key` y nunca exponen tokens descifrados de GitHub o Mega hacia n8n ni hacia el LLM.
- **Inmutabilidad Garantizada:** El módulo de consulta de Telegram solo tiene acceso a una instancia de base de datos abierta en modo `SQLITE_OPEN_READONLY` (`file:app.db?mode=ro`), imposibilitando a nivel de driver cualquier modificación accidental o por _prompt injection_.
- **Higiene de Archivos Temporales:** Cada trabajo del Worker crea su propia carpeta efímera y la elimina inmediatamente tras obtener el JSON de Gemini, evitando acumulación en disco.

### Estructura Recomendada del Repositorio Local

```text
video-analyzer/
├── docker-compose.yml          # Servicios: web-api, worker, n8n
├── data/
│   ├── app.db                  # Base de datos SQLite (WAL)
│   └── n8n/                    # Persistencia de flujos de n8n
├── web-api/                    # Portal Next.js + API REST + RAG Read-Only
├── worker/                     # Servicio Python/Go con yt-dlp, ffmpeg y Gemini SDK
├── n8n-workflows/              # Exportaciones JSON de los flujos de Telegram
└── ARCHITECTURE.md             # Este documento
```

### Respaldos de SQLite en Caliente

Debido al uso de `WAL mode`, nunca se debe copiar `app.db` con `cp` mientras los servicios estén activos. Utilizar la API de backup online mediante un cron diario:
```bash
sqlite3 ./data/app.db ".backup './data/backups/app-$(date +%F).db'"
```
