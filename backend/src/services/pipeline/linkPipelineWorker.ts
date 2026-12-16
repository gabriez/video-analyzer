import path from "node:path";
import type Database from "better-sqlite3";
import type { DataSource } from "typeorm";

import { AnalyzedLinkRepository } from "../../database/repositories/AnalyzedLinkRepository.js";
import { NoteChunkRepository } from "../../database/repositories/NoteChunkRepository.js";
import { OAuthConnectionRepository } from "../../database/repositories/OAuthConnectionRepository.js";
import { logger as defaultLogger } from "../../logger.js";
import type { Logger } from "../../types/logger.js";
import { type EmbeddedChunk, embedChunks, type OpenRouterEmbeddingClientLike } from "../ai/embeddingService.js";
import { extractMediaInsights, type GeminiExtraction, type OpenRouterChatClientLike } from "../ai/geminiService.js";
import { type IngestedMedia, ingestMedia } from "../media/downloader.js";
import { cleanupJobWorkspace, normalizeGalleryImages, normalizeVideo } from "../media/mediaNormalizer.js";
import { type AnalysisCompletedWebhookOptions, sendAnalysisCompletedWebhook } from "../notifications/webhookService.js";
import { pushNoteToGitHub, sanitizePathSegment } from "../sync/githubSync.js";
import { pushNoteToMega } from "../sync/megaSync.js";
import { buildObsidianNote } from "./noteBuilder.js";

export interface AnalyzedLinkRow {
  id: string;
  user_id: string;
  platform: string;
  canonical_url: string;
  user_query: string | null;
  creator: string | null;
  title: string | null;
  category: string | null;
  tags_json: string;
  summary_tldr: string | null;
  github_path: string | null;
  github_commit_sha: string | null;
  mega_file_id: string | null;
  status: "queued" | "processing" | "completed" | "failed";
  error_message: string | null;
}

export interface LinkPipelineDeps {
  tempDir: string;
  sqliteDb?: Database.Database;
  encryptionKey: string;
  maxVideoDurationSeconds?: number;
  maxVideoSizeMb?: number;
  openRouterModel?: string;
  openRouterEmbeddingModel?: string;
  openRouterClient: OpenRouterChatClientLike & OpenRouterEmbeddingClientLike;
  logger?: Logger;
  webhookOptions?: AnalysisCompletedWebhookOptions;
  ingestMediaFn?: typeof ingestMedia;
  normalizeVideoFn?: typeof normalizeVideo;
  normalizeGalleryFn?: typeof normalizeGalleryImages;
  extractInsightsFn?: typeof extractMediaInsights;
  embedChunksFn?: typeof embedChunks;
  pushGitHubFn?: typeof pushNoteToGitHub;
  pushMegaFn?: typeof pushNoteToMega;
  sendWebhookFn?: typeof sendAnalysisCompletedWebhook;
  cleanupWorkspaceFn?: typeof cleanupJobWorkspace;
}

/**
 * Atomically claims the oldest `queued` job from `analyzed_links`.
 */
export async function claimNextQueuedLink(dataSource: DataSource): Promise<AnalyzedLinkRow | null> {
  const claimed = await new AnalyzedLinkRepository(dataSource).claimNextQueued();
  if (!claimed) return null;

  return {
    id: claimed.id,
    user_id: claimed.userId,
    platform: claimed.platform,
    canonical_url: claimed.canonicalUrl,
    user_query: claimed.userQuery,
    creator: claimed.creator,
    title: claimed.title,
    category: claimed.category,
    tags_json: claimed.tagsJson,
    summary_tldr: claimed.summaryTldr,
    github_path: claimed.githubPath,
    github_commit_sha: claimed.githubCommitSha,
    mega_file_id: claimed.megaFileId,
    status: claimed.status,
    error_message: claimed.errorMessage,
  };
}

async function persistChunksAndMetadataTx(
  dataSource: DataSource,
  linkId: string,
  userId: string,
  extraction: GeminiExtraction,
  embeddedChunks: EmbeddedChunk[],
  sqliteDb?: Database.Database,
): Promise<void> {
  const chunkRepo = new NoteChunkRepository(dataSource);
  const savedChunks = await chunkRepo.replaceForLink(
    linkId,
    userId,
    embeddedChunks.map((c) => ({ sectionTitle: c.section_title, chunkText: c.chunk_text })),
  );

  if (sqliteDb) {
    const insertVec = sqliteDb.prepare("INSERT INTO note_chunks_vec (chunk_id, user_id, embedding) VALUES (?, ?, ?)");
    for (let i = 0; i < savedChunks.length; i++) {
      const saved = savedChunks[i];
      const embedded = embeddedChunks[i];
      if (saved && embedded) {
        insertVec.run(BigInt(saved.id), userId, embedded.embedding);
      }
    }
  }

  await new AnalyzedLinkRepository(dataSource).updateMetadata(linkId, {
    creator: extraction.creator,
    title: extraction.title,
    category: extraction.category,
    tagsJson: JSON.stringify(extraction.tags),
    summaryTldr: extraction.tldr,
  });
}

/**
 * Executes the full pipeline for a single claimed `analyzed_links` job.
 * Guarantees `/tmp` job workspace cleanup in `finally`.
 */
export async function processAnalyzedLinkJob(dataSource: DataSource, link: AnalyzedLinkRow, deps: LinkPipelineDeps): Promise<void> {
  const jobLogger = (deps.logger ?? defaultLogger).child({ context: "LinkWorker", linkId: link.id, userId: link.user_id });
  const jobDir = path.join(deps.tempDir, link.id);

  const ingest = deps.ingestMediaFn ?? ingestMedia;
  const normVideo = deps.normalizeVideoFn ?? normalizeVideo;
  const normGallery = deps.normalizeGalleryFn ?? normalizeGalleryImages;
  const extract = deps.extractInsightsFn ?? extractMediaInsights;
  const embed = deps.embedChunksFn ?? embedChunks;
  const pushGH = deps.pushGitHubFn ?? pushNoteToGitHub;
  const pushMega = deps.pushMegaFn ?? pushNoteToMega;
  const notify = deps.sendWebhookFn ?? sendAnalysisCompletedWebhook;
  const cleanup = deps.cleanupWorkspaceFn ?? cleanupJobWorkspace;

  try {
    const ingested: IngestedMedia = await ingest(link.canonical_url, deps.tempDir, link.id, {
      maxDurationSeconds: deps.maxVideoDurationSeconds,
      maxSizeMb: deps.maxVideoSizeMb,
    });

    const normalizedMedia: IngestedMedia =
      ingested.kind === "video"
        ? { kind: "video", filePath: await normVideo(ingested.filePath, path.join(jobDir, "normalized.mp4")) }
        : { kind: "gallery", imagePaths: await normGallery(ingested.imagePaths, path.join(jobDir, "normalized_gallery")) };

    const extraction = await extract(
      {
        media: normalizedMedia,
        userQuery: link.user_query ?? undefined,
        model: deps.openRouterModel,
      },
      deps.openRouterClient,
    );

    const builtNote = buildObsidianNote({
      extraction,
      platform: link.platform,
      sourceUrl: link.canonical_url,
    });

    const embeddedChunks = await embed(builtNote.chunks, deps.openRouterClient, deps.openRouterEmbeddingModel);
    await persistChunksAndMetadataTx(dataSource, link.id, link.user_id, extraction, embeddedChunks, deps.sqliteDb);

    const slug = sanitizePathSegment(extraction.title, link.id.slice(0, 8));
    let githubPath: string | null = null;
    let githubCommitSha: string | null = null;
    let megaFileId: string | null = null;

    const connectionRepo = new OAuthConnectionRepository(dataSource);
    const linkRepo = new AnalyzedLinkRepository(dataSource);
    const ghConn = await connectionRepo.findByUserAndProvider(link.user_id, "github");

    if (ghConn?.encryptedCredentials) {
      const meta = JSON.parse(ghConn.metadataJson || "{}") as { repo?: string };
      if (meta.repo) {
        const ghResult = await pushGH({
          encryptedCredentials: ghConn.encryptedCredentials,
          repo: meta.repo,
          socialMedia: link.platform,
          category: extraction.category,
          slug,
          markdownContent: builtNote.markdown,
          encryptionKey: deps.encryptionKey,
        });
        githubPath = ghResult.github_path;
        githubCommitSha = ghResult.github_commit_sha;
      }
    }

    const megaConn = await connectionRepo.findByUserAndProvider(link.user_id, "mega");

    if (megaConn?.encryptedCredentials) {
      const meta = JSON.parse(megaConn.metadataJson || "{}") as { mega_folder?: string };
      const megaResult = await pushMega({
        encryptedCredentials: megaConn.encryptedCredentials,
        megaFolder: meta.mega_folder,
        fileName: `${slug}.md`,
        content: builtNote.markdown,
        encryptionKey: deps.encryptionKey,
      });
      megaFileId = megaResult.mega_file_id;
    }

    await linkRepo.markCompleted(link.id, { githubPath, githubCommitSha, megaFileId });

    await notify(
      dataSource,
      {
        userId: link.user_id,
        linkId: link.id,
        title: extraction.title,
        summaryTldr: extraction.tldr,
        githubPath,
        githubCommitSha,
        status: "completed",
        errorMessage: null,
      },
      deps.webhookOptions,
    );
  } catch (error) {
    const safeErrorMessage = error instanceof Error ? error.message : String(error);
    jobLogger.error({ errMessage: safeErrorMessage }, "Link processing job failed");

    await new AnalyzedLinkRepository(dataSource).updateStatus(link.id, "failed", safeErrorMessage.slice(0, 1000));

    try {
      await notify(
        dataSource,
        {
          userId: link.user_id,
          linkId: link.id,
          title: link.title,
          summaryTldr: null,
          githubPath: null,
          githubCommitSha: null,
          status: "failed",
          errorMessage: safeErrorMessage.slice(0, 1000),
        },
        deps.webhookOptions,
      );
    } catch {
      // Do not mask the primary job error if webhook notification also fails
    }
  } finally {
    await cleanup(jobDir);
  }
}

export class LinkWorkerDispatcher {
  private readonly activeJobs = new Set<Promise<void>>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private isShuttingDown = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly deps: LinkPipelineDeps,
    private readonly maxConcurrency = 3,
    private readonly pollIntervalMs = 2000,
  ) {}

  public start(): void {
    if (this.timer) return;
    this.isShuttingDown = false;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.pollIntervalMs);
    void this.tick();
  }

  public async stop(): Promise<void> {
    this.isShuttingDown = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.activeJobs.size > 0) {
      await Promise.allSettled([...this.activeJobs]);
    }
  }

  public async tick(): Promise<void> {
    if (this.isShuttingDown) return;

    while (this.activeJobs.size < this.maxConcurrency) {
      const claimed = await claimNextQueuedLink(this.dataSource);
      if (!claimed) break;

      const jobPromise = processAnalyzedLinkJob(this.dataSource, claimed, this.deps).finally(() => {
        this.activeJobs.delete(jobPromise);
      });
      this.activeJobs.add(jobPromise);
    }
  }
}
