import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import { hasAudioStream } from "./mediaProbe.js";

const execFileAsync = promisify(execFile);

export class MediaNormalizationError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "MediaNormalizationError";
  }
}

/**
 * Normalizes a video in a single FFmpeg pass: max 720px width, 1 FPS, H.264 CRF 28,
 * and mono 64kbps AAC audio (omitting audio cleanly when the source has no audio stream).
 */
export async function normalizeVideo(inputPath: string, outputPath: string): Promise<string> {
  if (!fs.existsSync(inputPath)) {
    throw new MediaNormalizationError(`Input video file does not exist: ${inputPath}`);
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const hasAudio = await hasAudioStream(inputPath);

  const args = [
    "-y",
    "-i",
    inputPath,
    "-vf",
    "scale='min(720,iw)':-2,fps=1",
    "-c:v",
    "libx264",
    "-crf",
    "28",
    "-preset",
    "veryfast",
    ...(hasAudio ? ["-c:a", "aac", "-b:a", "64k", "-ac", "1"] : ["-an"]),
    outputPath,
  ];

  try {
    await execFileAsync("ffmpeg", args);
    if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size === 0) {
      throw new MediaNormalizationError(`Normalized video was not created or is empty: ${outputPath}`);
    }
    return outputPath;
  } catch (error) {
    if (error instanceof MediaNormalizationError) {
      throw error;
    }
    throw new MediaNormalizationError(`Failed to normalize video ${inputPath}: ${error instanceof Error ? error.message : String(error)}`, error);
  }
}

/**
 * Resizes/normalizes gallery images to <= 1280px JPEG files in `outputDir`.
 */
export async function normalizeGalleryImages(imagePaths: string[], outputDir: string): Promise<string[]> {
  fs.mkdirSync(outputDir, { recursive: true });
  const normalizedPaths: string[] = [];

  for (let i = 0; i < imagePaths.length; i++) {
    const srcPath = imagePaths[i];
    if (!srcPath || !fs.existsSync(srcPath)) {
      throw new MediaNormalizationError(`Gallery image file does not exist: ${String(srcPath)}`);
    }

    const destPath = path.join(outputDir, `image_${String(i + 1).padStart(3, "0")}.jpg`);
    const args = ["-y", "-i", srcPath, "-vf", "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease", "-q:v", "3", destPath];

    try {
      await execFileAsync("ffmpeg", args);
      if (!fs.existsSync(destPath) || fs.statSync(destPath).size === 0) {
        throw new MediaNormalizationError(`Normalized image was not created or is empty: ${destPath}`);
      }
      normalizedPaths.push(destPath);
    } catch (error) {
      if (error instanceof MediaNormalizationError) {
        throw error;
      }
      throw new MediaNormalizationError(
        `Failed to normalize gallery image ${srcPath}: ${error instanceof Error ? error.message : String(error)}`,
        error,
      );
    }
  }

  return normalizedPaths;
}

/**
 * Removes an isolated job workspace directory safely inside `finally` blocks.
 */
export async function cleanupJobWorkspace(jobDir: string): Promise<void> {
  if (!jobDir) return;
  await fs.promises.rm(jobDir, { recursive: true, force: true });
}
