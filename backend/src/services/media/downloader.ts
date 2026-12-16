import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import type { DownloadOptions } from "../../types/downloader.js";
import { downloadGallery, type ExecFileFn, type GalleryDownloadOptions } from "./galleryDownloader.js";

const execFileAsync = promisify(execFile);

export class DownloadError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "DownloadError";
  }
}

export class DownloadTimeoutError extends DownloadError {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message, cause);
    this.name = "DownloadTimeoutError";
  }
}

export class VideoGuardrailError extends DownloadError {
  constructor(message: string) {
    super(message);
    this.name = "VideoGuardrailError";
  }
}

export type { DownloadOptions } from "../../types/downloader.js";

export type IngestedMedia = { kind: "video"; filePath: string } | { kind: "gallery"; imagePaths: string[] };

export interface MediaIngestionOptions extends DownloadOptions {
  maxDurationSeconds?: number;
  maxSizeMb?: number;
  gallery?: GalleryDownloadOptions;
}

const DEFAULT_TIMEOUT_MS = 180_000; // 3 minutes max

function isImageOnlyYtDlpError(error: unknown): boolean {
  const err = error as { message?: string; stderr?: string };
  const combined = `${err.message ?? ""} ${err.stderr ?? ""}`.toLowerCase();
  return (
    combined.includes("no video formats found") || combined.includes("there is no video in this post") || combined.includes("no video could be found")
  );
}

/**
 * Checks video metadata via `yt-dlp --dump-json --no-playlist` against duration and size guardrails.
 */
export async function checkVideoGuardrails(
  url: string,
  options: { maxDurationSeconds?: number; maxSizeMb?: number; timeoutMs?: number } = {},
  execFn: ExecFileFn = execFileAsync,
): Promise<{ durationSeconds?: number; estimatedSizeBytes?: number }> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const { stdout } = await execFn("yt-dlp", ["--dump-json", "--no-playlist", url], { timeout: timeoutMs });

  const metadata = JSON.parse(stdout) as { duration?: number; filesize?: number; filesize_approx?: number };
  const durationSeconds = typeof metadata.duration === "number" ? metadata.duration : undefined;
  const estimatedSizeBytes =
    typeof metadata.filesize === "number" ? metadata.filesize : typeof metadata.filesize_approx === "number" ? metadata.filesize_approx : undefined;

  if (options.maxDurationSeconds !== undefined && durationSeconds !== undefined && durationSeconds > options.maxDurationSeconds) {
    throw new VideoGuardrailError(`Video duration (${durationSeconds}s) exceeds MAX_VIDEO_DURATION_SECONDS (${options.maxDurationSeconds}s)`);
  }

  if (options.maxSizeMb !== undefined && estimatedSizeBytes !== undefined) {
    const maxBytes = options.maxSizeMb * 1024 * 1024;
    if (estimatedSizeBytes > maxBytes) {
      throw new VideoGuardrailError(`Video size (${estimatedSizeBytes} bytes) exceeds MAX_VIDEO_SIZE_MB (${options.maxSizeMb} MB)`);
    }
  }

  return { durationSeconds, estimatedSizeBytes };
}

/**
 * Downloads a video from a given URL (social media or direct link) using `yt-dlp`.
 * Enforces a maximum resolution of 720p and outputs an MP4 file to `${outputDir}/${jobId}/input.mp4`.
 */
export async function downloadVideo(
  url: string,
  outputDir: string,
  jobId: string,
  options: DownloadOptions = {},
  execFn: ExecFileFn = execFileAsync,
): Promise<string> {
  if (!url || typeof url !== "string" || url.trim().length === 0) {
    throw new DownloadError(`Invalid video URL provided: URL is ${String(url)}`);
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const targetDir = path.join(outputDir, jobId);
  const targetPath = path.join(targetDir, "input.mp4");

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const args = [
    "-f",
    "bestvideo[height<=720]+bestaudio/best[height<=720]/best",
    "--merge-output-format",
    "mp4",
    "--no-playlist",
    "-o",
    targetPath,
    url,
  ];

  try {
    await execFn("yt-dlp", args, { timeout: timeoutMs });

    if (!fs.existsSync(targetPath)) {
      throw new DownloadError(`yt-dlp exited successfully but target file does not exist at ${targetPath}`);
    }

    const stat = fs.statSync(targetPath);
    if (stat.size === 0) {
      throw new DownloadError(`Downloaded video file is empty (0 bytes) at ${targetPath}`);
    }

    return targetPath;
  } catch (error: unknown) {
    const execErr = error as {
      killed?: boolean;
      signal?: string;
      code?: string | number;
      message?: string;
      stderr?: string;
    };

    if (execErr.killed || execErr.signal === "SIGTERM" || execErr.code === "ETIMEDOUT") {
      throw new DownloadTimeoutError(`Video download timed out after ${timeoutMs}ms for URL: ${url}`, error);
    }

    if (error instanceof DownloadError) {
      throw error;
    }

    const stderrDetails = execErr.stderr ? ` Stderr: ${execErr.stderr}` : "";
    throw new DownloadError(`Failed to download video from ${url}.${stderrDetails} Reason: ${execErr.message ?? String(error)}`, error);
  }
}

/**
 * Unified media ingestion: checks video guardrails and downloads via `yt-dlp`,
 * falling back to `gallery-dl` when `yt-dlp` reports an image-only post.
 */
export async function ingestMedia(
  url: string,
  outputDir: string,
  jobId: string,
  options: MediaIngestionOptions = {},
  deps: {
    execYtDlp?: ExecFileFn;
    execGalleryDl?: ExecFileFn;
  } = {},
): Promise<IngestedMedia> {
  const execYtDlp = deps.execYtDlp ?? execFileAsync;

  try {
    if (options.maxDurationSeconds !== undefined || options.maxSizeMb !== undefined) {
      await checkVideoGuardrails(
        url,
        {
          maxDurationSeconds: options.maxDurationSeconds,
          maxSizeMb: options.maxSizeMb,
          timeoutMs: options.timeoutMs,
        },
        execYtDlp,
      );
    }

    const filePath = await downloadVideo(url, outputDir, jobId, options, execYtDlp);
    if (options.maxSizeMb !== undefined) {
      const stat = fs.statSync(filePath);
      const maxBytes = options.maxSizeMb * 1024 * 1024;
      if (stat.size > maxBytes) {
        throw new VideoGuardrailError(`Downloaded video size (${stat.size} bytes) exceeds MAX_VIDEO_SIZE_MB (${options.maxSizeMb} MB)`);
      }
    }

    return { kind: "video", filePath };
  } catch (error) {
    if (error instanceof VideoGuardrailError) {
      throw error;
    }
    if (isImageOnlyYtDlpError(error)) {
      return downloadGallery(url, outputDir, jobId, options.gallery, deps.execGalleryDl);
    }
    throw error;
  }
}
