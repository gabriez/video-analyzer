import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ingestMedia, VideoGuardrailError } from "../../../services/media/downloader.js";
import { downloadGallery, GalleryDownloadError, GalleryDownloadTimeoutError } from "../../../services/media/galleryDownloader.js";

describe("Gallery Downloader & Unified Media Ingestion", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "va-gallery-test-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("should download gallery images into outputDir/jobId/gallery/", async () => {
    const result = await downloadGallery("https://www.instagram.com/p/C99999", tmpDir, "job-1", { maxFiles: 10 }, async (_file, args) => {
      const dirIdx = args.indexOf("--directory");
      const galleryDir = args[dirIdx + 1] ?? "";
      fs.writeFileSync(path.join(galleryDir, "001.jpg"), Buffer.from("fake-jpg-1"));
      fs.writeFileSync(path.join(galleryDir, "002.webp"), Buffer.from("fake-webp-2"));
      return { stdout: "", stderr: "" };
    });

    expect(result.kind).toBe("gallery");
    expect(result.imagePaths).toHaveLength(2);
    expect(result.imagePaths[0]).toContain(path.join("job-1", "gallery", "001.jpg"));
  });

  it("should throw GalleryDownloadTimeoutError on timeout", async () => {
    await expect(
      downloadGallery("https://www.instagram.com/p/C99999", tmpDir, "job-timeout", { timeoutMs: 100 }, async () => {
        const err = new Error("Timed out") as Error & { killed: boolean; signal: string };
        err.killed = true;
        err.signal = "SIGTERM";
        throw err;
      }),
    ).rejects.toThrowError(GalleryDownloadTimeoutError);
  });

  it("should enforce maxFiles guardrail on downloaded gallery", async () => {
    await expect(
      downloadGallery("https://www.instagram.com/p/C99999", tmpDir, "job-limit", { maxFiles: 2 }, async (_file, args) => {
        const dirIdx = args.indexOf("--directory");
        const galleryDir = args[dirIdx + 1] ?? "";
        fs.writeFileSync(path.join(galleryDir, "1.jpg"), Buffer.from("a"));
        fs.writeFileSync(path.join(galleryDir, "2.jpg"), Buffer.from("b"));
        fs.writeFileSync(path.join(galleryDir, "3.jpg"), Buffer.from("c"));
        return { stdout: "", stderr: "" };
      }),
    ).rejects.toThrowError(GalleryDownloadError);
  });

  it("should fall back from yt-dlp to gallery-dl when yt-dlp reports no video formats", async () => {
    const result = await ingestMedia(
      "https://www.instagram.com/p/C99999",
      tmpDir,
      "job-fallback",
      { maxDurationSeconds: 600, maxSizeMb: 150 },
      {
        execYtDlp: async () => {
          const err = new Error("ERROR: No video formats found!") as Error & { stderr: string };
          err.stderr = "ERROR: [Instagram] No video formats found!";
          throw err;
        },
        execGalleryDl: async (_file, args) => {
          const dirIdx = args.indexOf("--directory");
          const galleryDir = args[dirIdx + 1] ?? "";
          fs.writeFileSync(path.join(galleryDir, "slide1.jpg"), Buffer.from("slide-1"));
          return { stdout: "", stderr: "" };
        },
      },
    );

    expect(result.kind).toBe("gallery");
    if (result.kind === "gallery") {
      expect(result.imagePaths).toHaveLength(1);
    }
  });

  it("should reject videos exceeding MAX_VIDEO_DURATION_SECONDS before downloading", async () => {
    await expect(
      ingestMedia(
        "https://www.youtube.com/watch?v=long",
        tmpDir,
        "job-long",
        { maxDurationSeconds: 600 },
        {
          execYtDlp: async () => ({
            stdout: JSON.stringify({ duration: 3600, filesize_approx: 50_000_000 }),
            stderr: "",
          }),
        },
      ),
    ).rejects.toThrowError(VideoGuardrailError);
  });
});
