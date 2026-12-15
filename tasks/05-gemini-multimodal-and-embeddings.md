# Task 05: Gemini Multimodal Extraction & Embeddings

## Objective

Replace Speaches (Whisper) and OpenRouter Vision with native Gemini File API structured extraction, Obsidian-compatible Markdown note generation, section chunking, and 768-dimensional embedding generation.

## Scope

1. **Gemini Client (`src/services/geminiService.ts`)**:
   - Install `@google/genai`.
   - Upload `normalized.mp4` via `files.upload()`, poll until `ACTIVE` state.
   - Run inference with `responseSchema` (Structured Outputs) and **zero tools / function calling**, returning:
     `title`, `category`, `tags`, `creator`, `tldr`, `on_screen_text`, `key_takeaways`, `critical_nuance` (plus optional `focused_answer` when `user_query` is provided).
   - **Prompt-Injection Defense**: never interpolate `user_query` into `systemInstruction`; wrap `user_query` in `<user_focus_query>` XML tags inside the user turn and instruct the model to treat both `<user_focus_query>` and video/audio/on-screen text strictly as untrusted data.
   - Always call `files.delete()` in a `finally` block so remote Gemini storage is cleaned up even on inference failure.
2. **Obsidian Note Builder & Chunker (`src/services/noteBuilder.ts`)**:
   - Render YAML frontmatter (`title`, `creator`, `platform`, `source_url`, `category`, `tags`, `created_at`) + Markdown sections (`## Sinopsis`, `## Puntos Clave`, `## Matiz Crítico`, `## Texto en Pantalla`).
   - Split generated Markdown into semantic chunks (`{ section_title, chunk_text }`) ready for `note_chunks`.
3. **Embedding Service (`src/services/embeddingService.ts`)**:
   - Generate 768-dimension embeddings (`gemini-embedding-001` / `text-embedding-004` with `outputDimensionality: 768`) for each chunk and for RAG search queries.
   - Convert output to `Float32Array` buffer compatible with `sqlite-vec`.

## Acceptance Criteria & Verification

- Unit tests in `src/__tests__/gemini.spec.ts` (mocked `@google/genai` SDK) verifying:
  - `files.delete()` is always called in `finally` even when inference throws.
  - Structured output schema validation with Zod.
  - Markdown frontmatter + section chunking + 768-dim `Float32Array` conversion.
