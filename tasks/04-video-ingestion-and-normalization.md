# Task 04: Media Ingestion (`yt-dlp` + `gallery-dl`) & FFmpeg Normalization

## Objective

Adapt media downloading with URL canonicalization and resource guardrails—supporting both video (`yt-dlp`) and image/carousel posts (`gallery-dl`)—and replace frame-by-frame/audio-split extraction with unified `ffmpeg` normalization (`1 FPS / max 720p / mono audio`) in an isolated temp workspace.

## Scope

1. **URL Canonicalizer (`src/utils/urlCanonicalizer.ts`)**:
   - Strip tracking query parameters (`utm_*`, `igsh`, `_t`, `fbclid`, `si`, etc.).
   - Normalize platform identifiers (TikTok, Instagram, YouTube, X) and detect `platform`.
2. **Downloader Guardrails (`src/services/downloader.ts`)**:
   - Retain `ytdlp-nodejs` for video URLs with isolated per-job temp directory (`/tmp/analyzer/<job_id>/`).
   - Enforce `MAX_VIDEO_DURATION_SECONDS` (via `yt-dlp` metadata check before download) and `MAX_VIDEO_SIZE_MB` to prevent disk/API exhaustion on long YouTube videos.
   - Add **`gallery-dl` downloader** (`src/services/galleryDownloader.ts` or unified ingestion strategy):
     - Fallback (or primary for image/carousel posts on Instagram/X/TikTok) when `yt-dlp` reports no video formats / image-only post.
     - Download images into `/tmp/analyzer/<job_id>/gallery/` with bounded file count/size guardrails and execution timeout.
     - Return discriminated media result (`{ kind: 'video', filePath }` | `{ kind: 'gallery', imagePaths }`).
3. **Media Normalizer (`src/services/mediaNormalizer.ts`)**:
   - For `kind: 'video'`: single-pass `ffmpeg` normalization:

     ```bash
     ffmpeg -i input.mp4 \
       -vf "scale='min(720,iw)':-2,fps=1" \
       -c:v libx264 -crf 28 -preset veryfast \
       -c:a aac -b:a 64k -ac 1 \
       normalized.mp4
     ```
   - Handle videos without an audio stream gracefully (omit/map optional audio so `ffmpeg` does not fail).
   - For `kind: 'gallery'`: resize/normalize oversized images (`<= 1280px` / JPEG/WebP) if needed before Gemini upload.
   - Provide `cleanupJobWorkspace(jobDir)` helper for `finally` blocks.

## Acceptance Criteria & Verification

- Unit tests for `urlCanonicalizer` across TikTok, Instagram, YouTube, and X URLs.
- Unit tests for `gallery-dl` integration (mocked CLI output + timeout/file-limit guardrails + fallback from `yt-dlp` on image-only posts).
- Integration tests in `src/__tests__/media.spec.ts` using existing real video fixtures (with audio and without audio) verifying `normalized.mp4` dimensions (`<=720px` width), `1 FPS`, mono audio (when present), and temp directory cleanup.
