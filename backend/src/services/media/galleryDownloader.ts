import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export class GalleryDownloadError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "GalleryDownloadError";
  }
}

export class GalleryDownloadTimeoutError extends GalleryDownloadError {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message, cause);
    this.name = "GalleryDownloadTimeoutError";
  }
}

export interface GalleryDownloadOptions {
  timeoutMs?: number;
  maxFiles?: number;
  maxTotalSizeMb?: number;
}

export type ExecFileFn = (file: string, args: string[], options: { timeout?: number }) => Promise<{ stdout: string; stderr: string }>;

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_FILES = 20;
const DEFAULT_MAX_TOTAL_SIZE_MB = 100;
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

function collectImagesRecursively(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectImagesRecursively(fullPath));
    } else if (entry.isFile() && IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      files.push(fullPath);
    }
  }

  return files.sort();
}

/**
 * Downloads image/carousel posts into `${outputDir}/${jobId}/gallery/` via `gallery-dl`
 * while enforcing execution timeout, file count, and total size guardrails.
 */
export async function downloadGallery(
  url: string,
  outputDir: string,
  jobId: string,
  options: GalleryDownloadOptions = {},
  execFn: ExecFileFn = execFileAsync,
): Promise<{ kind: "gallery"; imagePaths: string[] }> {
  if (!url || url.trim().length === 0) {
    throw new GalleryDownloadError("Invalid gallery URL provided");
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES;
  const maxTotalSizeBytes = (options.maxTotalSizeMb ?? DEFAULT_MAX_TOTAL_SIZE_MB) * 1024 * 1024;

  const galleryDir = path.join(outputDir, jobId, "gallery");
  fs.mkdirSync(galleryDir, { recursive: true });

  const args = ["--directory", galleryDir, "--range", `1-${maxFiles}`, url];

  try {
    await execFn("gallery-dl", args, { timeout: timeoutMs });
  } catch (error: unknown) {
    const execErr = error as { killed?: boolean; signal?: string; code?: string | number; message?: string; stderr?: string };
    if (execErr.killed || execErr.signal === "SIGTERM" || execErr.code === "ETIMEDOUT") {
      throw new GalleryDownloadTimeoutError(`Gallery download timed out after ${timeoutMs}ms for URL: ${url}`, error);
    }
    const stderrDetails = execErr.stderr ? ` Stderr: ${execErr.stderr}` : "";
    throw new GalleryDownloadError(`Failed to download gallery from ${url}.${stderrDetails} Reason: ${execErr.message ?? String(error)}`, error);
  }

  const imagePaths = collectImagesRecursively(galleryDir);
  if (imagePaths.length === 0) {
    throw new GalleryDownloadError(`gallery-dl exited without downloading any images for ${url}`);
  }

  if (imagePaths.length > maxFiles) {
    throw new GalleryDownloadError(`Gallery exceeded max file limit (${imagePaths.length} > ${maxFiles})`);
  }

  let totalBytes = 0;
  for (const filePath of imagePaths) {
    totalBytes += fs.statSync(filePath).size;
  }

  if (totalBytes > maxTotalSizeBytes) {
    throw new GalleryDownloadError(`Gallery total size (${totalBytes} bytes) exceeds limit (${maxTotalSizeBytes} bytes)`);
  }

  return { kind: "gallery", imagePaths };
}
