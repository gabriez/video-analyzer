import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createSqliteDataSource } from "../../../database/appDataSource.js";
import { createAiClients } from "../../../services/ai/aiClients.js";
import { ResumeDatabaseService } from "../../../services/database/resumeDatabaseService.js";
import * as downloader from "../../../services/media/downloader.js";
import { type JobProcessorServices, processJob, WorkerDispatcher } from "../../../services/pipeline/workerDispatcher.js";
import type { IResumeDatabaseService } from "../../../types/database.js";
import { ResumeStatus } from "../../../types/resume.js";

describe("Background Worker & Pool Dispatcher Concurrency", () => {
  let tempBaseDir: string;
  let dataSource: DataSource;
  let databaseService: ResumeDatabaseService;

  beforeAll(async () => {
    tempBaseDir = fs.mkdtempSync(path.join(os.tmpdir(), "worker-test-"));
    dataSource = createSqliteDataSource(path.join(tempBaseDir, "worker.sqlite"));
    await dataSource.initialize();
    await dataSource.synchronize();
    databaseService = new ResumeDatabaseService(dataSource);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
    if (tempBaseDir && fs.existsSync(tempBaseDir)) {
      fs.rmSync(tempBaseDir, { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    await databaseService.clear();
    vi.restoreAllMocks();
  });

  it("should run jobs concurrently without blocking Job 2 behind Job 1", async () => {
    const job1 = await databaseService.createAndSave({
      telegramId: "user-1",
      videoUrl: "https://example.com/job1.mp4",
    });
    const job2 = await databaseService.createAndSave({
      telegramId: "user-2",
      videoUrl: "https://example.com/job2.mp4",
    });

    let resolveJob1Download!: () => void;
    const job1DownloadPromise = new Promise<void>((resolve) => {
      resolveJob1Download = resolve;
    });

    const activeJobIds: string[] = [];

    const mockServices: JobProcessorServices = {
      downloadVideo: vi.fn().mockImplementation(async (_url, _dir, jobId) => {
        activeJobIds.push(jobId);
        if (jobId === String(job1.id)) {
          await job1DownloadPromise;
        }
        return path.join(tempBaseDir, jobId, "input.mp4");
      }),
      hasAudioStream: vi.fn().mockResolvedValue(true),
      extractAudio: vi.fn().mockResolvedValue("/path/audio.mp3"),
      transcribeAudio: vi.fn().mockResolvedValue("Transcribed text"),
      extractFrames: vi.fn().mockResolvedValue(["/path/frame_0001.jpg"]),
      analyzeVideoContext: vi.fn().mockResolvedValue("Video summary markdown"),
      sendWebhookNotification: vi.fn().mockResolvedValue({ success: true, attempts: 1 }),
    };

    // Mock claimNextPending in databaseService for dispatcher test
    const queue = [job1, job2];
    const mockDbService: IResumeDatabaseService = {
      ...databaseService,
      createAndSave: databaseService.createAndSave.bind(databaseService),
      claimNextPending: vi.fn().mockImplementation(async () => queue.shift() ?? null),
      markProcessed: databaseService.markProcessed.bind(databaseService),
      markSent: databaseService.markSent.bind(databaseService),
      markFailed: databaseService.markFailed.bind(databaseService),
      recordDeliveryFailure: databaseService.recordDeliveryFailure.bind(databaseService),
      findById: databaseService.findById.bind(databaseService),
      countPending: databaseService.countPending.bind(databaseService),
      clear: databaseService.clear.bind(databaseService),
    };

    const aiClients = createAiClients({
      whisperUrl: "http://localhost:8000/v1",
      openRouterApiKey: "dummy-key",
    });

    const dispatcher = new WorkerDispatcher({
      databaseService: mockDbService,
      aiClients,
      maxConcurrency: 2,
      tempDir: tempBaseDir,
      services: mockServices,
      pollIntervalMs: 50,
    });

    dispatcher.start();

    // Wait until both jobs are simultaneously active
    await vi.waitFor(
      () => {
        expect(activeJobIds).toContain(String(job1.id));
        expect(activeJobIds).toContain(String(job2.id));
      },
      { timeout: 3000, interval: 50 },
    );

    // Release Job 1
    resolveJob1Download();

    await vi.waitFor(
      async () => {
        const updated1 = await databaseService.findById(job1.id);
        const updated2 = await databaseService.findById(job2.id);
        expect(updated1?.status).toBe(ResumeStatus.Sent);
        expect(updated2?.status).toBe(ResumeStatus.Sent);
      },
      { timeout: 3000, interval: 50 },
    );

    await dispatcher.stop();
  });

  it("should enforce bounded capacity and never exceed MAX_CONCURRENT_JOBS", async () => {
    const jobList = await Promise.all([
      databaseService.createAndSave({ telegramId: "u1", videoUrl: "https://example.com/1.mp4" }),
      databaseService.createAndSave({ telegramId: "u2", videoUrl: "https://example.com/2.mp4" }),
      databaseService.createAndSave({ telegramId: "u3", videoUrl: "https://example.com/3.mp4" }),
      databaseService.createAndSave({ telegramId: "u4", videoUrl: "https://example.com/4.mp4" }),
    ]);

    let currentlyRunning = 0;
    let maxObservedRunning = 0;

    const mockServices: JobProcessorServices = {
      downloadVideo: vi.fn().mockImplementation(async () => {
        currentlyRunning++;
        if (currentlyRunning > maxObservedRunning) {
          maxObservedRunning = currentlyRunning;
        }
        await new Promise((r) => setTimeout(r, 100));
        currentlyRunning--;
        return "/tmp/input.mp4";
      }),
      hasAudioStream: vi.fn().mockResolvedValue(false),
      extractAudio: vi.fn().mockResolvedValue("/tmp/audio.mp3"),
      transcribeAudio: vi.fn().mockResolvedValue(""),
      extractFrames: vi.fn().mockResolvedValue(["/tmp/frame.jpg"]),
      analyzeVideoContext: vi.fn().mockResolvedValue("summary"),
      sendWebhookNotification: vi.fn().mockResolvedValue({ success: true, attempts: 1 }),
    };

    const queue = [...jobList];
    const mockDbService: IResumeDatabaseService = {
      createAndSave: databaseService.createAndSave.bind(databaseService),
      claimNextPending: vi.fn().mockImplementation(async () => queue.shift() ?? null),
      markProcessed: databaseService.markProcessed.bind(databaseService),
      markSent: databaseService.markSent.bind(databaseService),
      markFailed: databaseService.markFailed.bind(databaseService),
      recordDeliveryFailure: databaseService.recordDeliveryFailure.bind(databaseService),
      findById: databaseService.findById.bind(databaseService),
      countPending: databaseService.countPending.bind(databaseService),
      clear: databaseService.clear.bind(databaseService),
    };

    const aiClients = createAiClients({
      whisperUrl: "http://localhost:8000/v1",
      openRouterApiKey: "dummy-key",
    });

    const dispatcher = new WorkerDispatcher({
      databaseService: mockDbService,
      aiClients,
      maxConcurrency: 2, // Hard limit of 2 concurrent jobs
      tempDir: tempBaseDir,
      services: mockServices,
      pollIntervalMs: 20,
    });

    dispatcher.start();

    await vi.waitFor(
      async () => {
        const remaining = await databaseService.countPending();
        expect(remaining).toBe(0);
      },
      { timeout: 4000, interval: 50 },
    );

    await dispatcher.stop();

    expect(maxObservedRunning).toBeLessThanOrEqual(2);
    expect(maxObservedRunning).toBeGreaterThanOrEqual(1);
  });

  it("should isolate faults: Job 1 failure does not crash or abort Job 2", async () => {
    const jobFail = await databaseService.createAndSave({
      telegramId: "fail-user",
      videoUrl: "https://example.com/corrupt.mp4",
    });
    const jobSuccess = await databaseService.createAndSave({
      telegramId: "success-user",
      videoUrl: "https://example.com/valid.mp4",
    });

    const mockServices: JobProcessorServices = {
      downloadVideo: vi.fn().mockImplementation(async (_url, _dir, jobId) => {
        if (jobId === String(jobFail.id)) {
          throw new downloader.DownloadError("Simulated video download corrupt error");
        }
        return "/tmp/valid.mp4";
      }),
      hasAudioStream: vi.fn().mockResolvedValue(true),
      extractAudio: vi.fn().mockResolvedValue("/tmp/audio.mp3"),
      transcribeAudio: vi.fn().mockResolvedValue("Text"),
      extractFrames: vi.fn().mockResolvedValue(["/tmp/frame.jpg"]),
      analyzeVideoContext: vi.fn().mockResolvedValue("Success summary"),
      sendWebhookNotification: vi.fn().mockResolvedValue({ success: true, attempts: 1 }),
    };

    const queue = [jobFail, jobSuccess];
    const mockDbService: IResumeDatabaseService = {
      createAndSave: databaseService.createAndSave.bind(databaseService),
      claimNextPending: vi.fn().mockImplementation(async () => queue.shift() ?? null),
      markProcessed: databaseService.markProcessed.bind(databaseService),
      markSent: databaseService.markSent.bind(databaseService),
      markFailed: databaseService.markFailed.bind(databaseService),
      recordDeliveryFailure: databaseService.recordDeliveryFailure.bind(databaseService),
      findById: databaseService.findById.bind(databaseService),
      countPending: databaseService.countPending.bind(databaseService),
      clear: databaseService.clear.bind(databaseService),
    };

    const aiClients = createAiClients({
      whisperUrl: "http://localhost:8000/v1",
      openRouterApiKey: "dummy-key",
    });

    const dispatcher = new WorkerDispatcher({
      databaseService: mockDbService,
      aiClients,
      maxConcurrency: 2,
      tempDir: tempBaseDir,
      services: mockServices,
      pollIntervalMs: 20,
    });

    dispatcher.start();

    await vi.waitFor(
      async () => {
        const failedResult = await databaseService.findById(jobFail.id);
        const successResult = await databaseService.findById(jobSuccess.id);

        expect(failedResult?.status).toBe(ResumeStatus.Failed);
        expect(failedResult?.errorMessage).toContain("Simulated video download corrupt error");

        expect(successResult?.status).toBe(ResumeStatus.Sent);
        expect(successResult?.content).toBe("Success summary");
      },
      { timeout: 3000, interval: 50 },
    );

    await dispatcher.stop();
  });

  it("should guarantee temp directory garbage collection per finished task", async () => {
    const job = await databaseService.createAndSave({
      telegramId: "gc-user",
      videoUrl: "https://example.com/gc.mp4",
    });

    const expectedJobDir = path.join(tempBaseDir, String(job.id));

    const mockServices: JobProcessorServices = {
      downloadVideo: vi.fn().mockImplementation(async () => {
        fs.mkdirSync(expectedJobDir, { recursive: true });
        fs.writeFileSync(path.join(expectedJobDir, "input.mp4"), "fake-bytes");
        return path.join(expectedJobDir, "input.mp4");
      }),
      hasAudioStream: vi.fn().mockResolvedValue(false),
      extractAudio: vi.fn().mockResolvedValue("/tmp/audio.mp3"),
      transcribeAudio: vi.fn().mockResolvedValue(""),
      extractFrames: vi.fn().mockResolvedValue([]),
      analyzeVideoContext: vi.fn().mockResolvedValue("Summary"),
      sendWebhookNotification: vi.fn().mockResolvedValue({ success: true, attempts: 1 }),
    };

    const aiClients = createAiClients({
      whisperUrl: "http://localhost:8000/v1",
      openRouterApiKey: "dummy-key",
    });

    await processJob(job, {
      databaseService,
      aiClients,
      tempDir: tempBaseDir,
      services: mockServices,
    });

    expect(fs.existsSync(expectedJobDir)).toBe(false);

    const updated = await databaseService.findById(job.id);
    expect(updated?.status).toBe(ResumeStatus.Sent);
  });

  it("should forward prompts to visionService and webhook notification", async () => {
    const job = await databaseService.createAndSave({
      telegramId: "prompt-user",
      videoUrl: "https://example.com/prompts.mp4",
      originalPrompt: "Guarda este video y resume los pasos en tejer",
      analysisPrompt: "dame los pasos mencionados",
      storagePrompt: "categoria tejer",
    });

    let capturedVisionOptions: unknown = null;
    let capturedWebhookPayload: unknown = null;

    const mockServices: JobProcessorServices = {
      downloadVideo: vi.fn().mockResolvedValue("/tmp/prompts.mp4"),
      hasAudioStream: vi.fn().mockResolvedValue(false),
      extractAudio: vi.fn().mockResolvedValue("/tmp/audio.mp3"),
      transcribeAudio: vi.fn().mockResolvedValue(""),
      extractFrames: vi.fn().mockResolvedValue([]),
      analyzeVideoContext: vi.fn().mockImplementation(async (opts) => {
        capturedVisionOptions = opts;
        return "Pasos observados";
      }),
      sendWebhookNotification: vi.fn().mockImplementation(async (payload) => {
        capturedWebhookPayload = payload;
        return { success: true, attempts: 1 };
      }),
    };

    const aiClients = createAiClients({
      whisperUrl: "http://localhost:8000/v1",
      openRouterApiKey: "dummy-key",
    });

    await processJob(job, {
      databaseService,
      aiClients,
      tempDir: tempBaseDir,
      services: mockServices,
    });

    expect((capturedVisionOptions as { analysisPrompt?: string })?.analysisPrompt).toBe("dame los pasos mencionados");
    expect(capturedWebhookPayload).toMatchObject({
      jobId: String(job.id),
      telegramId: "prompt-user",
      videoUrl: "https://example.com/prompts.mp4",
      originalPrompt: "Guarda este video y resume los pasos en tejer",
      analysisPrompt: "dame los pasos mencionados",
      storagePrompt: "categoria tejer",
      summary: "Pasos observados",
    });
  });
});

describe("LinkPipelineWorker & Analysis Completed Webhook", () => {
  it("should process queued link end-to-end, index chunks/vec, sync GitHub/Mega, and clean up temp dir", async () => {
    const crypto = await import("node:crypto");
    const { createSqliteDataSource } = await import("../../../database/appDataSource.js");
    const { AnalyzedLinkEntity } = await import("../../../database/entities/AnalyzedLinkEntity.js");
    const { NoteChunkEntity } = await import("../../../database/entities/NoteChunkEntity.js");
    const { OAuthConnectionEntity } = await import("../../../database/entities/OAuthConnectionEntity.js");
    const { UserEntity } = await import("../../../database/entities/UserEntity.js");
    const { encryptSecret } = await import("../../../utils/crypto.js");
    const { claimNextQueuedLink, processAnalyzedLinkJob } = await import("../../../services/pipeline/linkPipelineWorker.js");

    const encryptionKey = crypto.randomBytes(32).toString("hex");
    const dataSource = createSqliteDataSource(":memory:");
    dataSource.setOptions({ synchronize: true });
    await dataSource.initialize();

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "va-link-worker-"));

    try {
      await dataSource.getRepository(UserEntity).save({ id: "user-1", email: "u1@example.com", passwordHash: "pw" });
      await dataSource.getRepository(OAuthConnectionEntity).save([
        {
          id: "conn-gh",
          userId: "user-1",
          provider: "github",
          externalId: "101",
          encryptedCredentials: encryptSecret("gho_secret", encryptionKey),
          metadataJson: JSON.stringify({ repo: "octocat/vault" }),
        },
        {
          id: "conn-mega",
          userId: "user-1",
          provider: "mega",
          externalId: "mega@example.com",
          encryptedCredentials: encryptSecret(JSON.stringify({ sid: "s1" }), encryptionKey),
          metadataJson: JSON.stringify({ mega_folder: "/Vault" }),
        },
        {
          id: "conn-tg",
          userId: "user-1",
          provider: "telegram",
          externalId: "555444333",
          metadataJson: "{}",
        },
      ]);

      await dataSource.getRepository(AnalyzedLinkEntity).save({
        id: "link-1",
        userId: "user-1",
        platform: "youtube",
        canonicalUrl: "https://www.youtube.com/watch?v=abc",
        status: "queued",
      });

      const claimed = await claimNextQueuedLink(dataSource);
      expect(claimed?.id).toBe("link-1");
      expect(claimed?.status).toBe("processing");
      expect(await claimNextQueuedLink(dataSource)).toBeNull();
      if (!claimed) throw new Error("Expected claimed job");

      const jobDir = path.join(tmpRoot, "link-1");
      fs.mkdirSync(jobDir, { recursive: true });
      const webhookCalls: unknown[] = [];

      await processAnalyzedLinkJob(dataSource, claimed, {
        tempDir: tmpRoot,
        encryptionKey,
        openRouterClient: {
          chat: { completions: { create: vi.fn() } },
          embeddings: { create: vi.fn() },
        },
        ingestMediaFn: async () => ({ kind: "video", filePath: path.join(jobDir, "input.mp4") }),
        normalizeVideoFn: async (_in, out) => out,
        extractInsightsFn: async () => ({
          title: "WAL Mode Guide",
          category: "engineering",
          tags: ["sqlite"],
          creator: "@dev",
          tldr: "Use WAL mode.",
          on_screen_text: ["WAL"],
          key_takeaways: ["Fast reads"],
          critical_nuance: "Needs busy_timeout.",
        }),
        embedChunksFn: async (chunks) =>
          chunks.map((c) => ({
            ...c,
            embedding: new Float32Array(768).fill(0.1),
          })),
        pushGitHubFn: async () => ({ github_path: "youtube/engineering/wal-mode-guide.md", github_commit_sha: "sha123" }),
        pushMegaFn: async () => ({ mega_file_id: "mega-id-1" }),
        sendWebhookFn: async (_ds, payload) => {
          webhookCalls.push(payload);
          return { success: true, attempts: 1 };
        },
      });

      const updated = await dataSource.getRepository(AnalyzedLinkEntity).findOneByOrFail({ id: "link-1" });
      expect(updated.status).toBe("completed");
      expect(updated.title).toBe("WAL Mode Guide");
      expect(updated.githubPath).toBe("youtube/engineering/wal-mode-guide.md");
      expect(updated.githubCommitSha).toBe("sha123");
      expect(updated.megaFileId).toBe("mega-id-1");

      const chunkCount = await dataSource.getRepository(NoteChunkEntity).countBy({ linkId: "link-1" });
      expect(chunkCount).toBe(4);
      expect(fs.existsSync(jobDir)).toBe(false);
      expect(webhookCalls).toHaveLength(1);
    } finally {
      await dataSource.destroy();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("should mark job failed, clean up temp dir on error, and retry webhook with backoff", async () => {
    const crypto = await import("node:crypto");
    const { createSqliteDataSource } = await import("../../../database/appDataSource.js");
    const { AnalyzedLinkEntity } = await import("../../../database/entities/AnalyzedLinkEntity.js");
    const { OAuthConnectionEntity } = await import("../../../database/entities/OAuthConnectionEntity.js");
    const { UserEntity } = await import("../../../database/entities/UserEntity.js");
    const { claimNextQueuedLink, processAnalyzedLinkJob } = await import("../../../services/pipeline/linkPipelineWorker.js");
    const { sendAnalysisCompletedWebhook } = await import("../../../services/notifications/webhookService.js");

    const encryptionKey = crypto.randomBytes(32).toString("hex");
    const dataSource = createSqliteDataSource(":memory:");
    dataSource.setOptions({ synchronize: true });
    await dataSource.initialize();
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "va-link-fail-"));

    try {
      await dataSource.getRepository(UserEntity).save({ id: "user-1", email: "u1@example.com", passwordHash: "pw" });
      await dataSource.getRepository(OAuthConnectionEntity).save({
        id: "conn-tg",
        userId: "user-1",
        provider: "telegram",
        externalId: "555444333",
        metadataJson: "{}",
      });
      await dataSource.getRepository(AnalyzedLinkEntity).save({
        id: "link-fail",
        userId: "user-1",
        platform: "youtube",
        canonicalUrl: "https://www.youtube.com/watch?v=fail",
        status: "queued",
      });

      const claimed = await claimNextQueuedLink(dataSource);
      if (!claimed) throw new Error("Expected claimed job");
      const jobDir = path.join(tmpRoot, "link-fail");
      fs.mkdirSync(jobDir, { recursive: true });

      await processAnalyzedLinkJob(dataSource, claimed, {
        tempDir: tmpRoot,
        encryptionKey,
        openRouterClient: {
          chat: { completions: { create: vi.fn() } },
          embeddings: { create: vi.fn() },
        },
        ingestMediaFn: async () => {
          throw new Error("yt-dlp failed: 404");
        },
        sendWebhookFn: async () => ({ success: true, attempts: 1 }),
      });

      const failedRow = await dataSource.getRepository(AnalyzedLinkEntity).findOneByOrFail({ id: "link-fail" });
      expect(failedRow.status).toBe("failed");
      expect(failedRow.errorMessage).toContain("yt-dlp failed: 404");
      expect(fs.existsSync(jobDir)).toBe(false);

      // Verify webhook retry with backoff
      const postFn = vi.fn().mockRejectedValueOnce(new Error("ECONNREFUSED")).mockResolvedValueOnce({ status: 200 });

      const webhookResult = await sendAnalysisCompletedWebhook(
        dataSource,
        {
          userId: "user-1",
          linkId: "link-fail",
          title: null,
          summaryTldr: null,
          githubPath: null,
          githubCommitSha: null,
          status: "failed",
          errorMessage: "yt-dlp failed: 404",
        },
        {
          webhookUrl: "http://n8n:5678",
          internalServiceKey: "secret-key",
          baseDelayMs: 1,
          maxDelayMs: 5,
          sleepFn: async () => {},
          postFn,
        },
      );

      expect(webhookResult).toEqual({ success: true, attempts: 2 });
      expect(postFn).toHaveBeenCalledTimes(2);
    } finally {
      await dataSource.destroy();
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
