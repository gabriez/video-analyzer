import path from "node:path";
import type Database from "better-sqlite3";

import { logger as defaultLogger } from "../logger.js";
import type { Logger } from "../types/logger.js";
import { type IngestedMedia, ingestMedia } from "./downloader.js";
import { type EmbeddedChunk, embedChunks, type OpenRouterEmbeddingClientLike } from "./embeddingService.js";
import { extractMediaInsights, type GeminiExtraction, type OpenRouterChatClientLike } from "./geminiService.js";
import { cleanupJobWorkspace, normalizeGalleryImages, normalizeVideo } from "./mediaNormalizer.js";
import { buildObsidianNote } from "./noteBuilder.js";
import { pushNoteToGitHub, sanitizePathSegment } from "./sync/githubSync.js";
import { pushNoteToMega } from "./sync/megaSync.js";
import { type AnalysisCompletedWebhookOptions, sendAnalysisCompletedWebhook } from "./webhookService.js";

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
export function claimNextQueuedLink(db: Database.Database): AnalyzedLinkRow | null {
  const row = db
    .prepare(
      `UPDATE analyzed_links
       SET status = 'processing', updated_at = datetime('now')
       WHERE id = (
         SELECT id FROM analyzed_links
         WHERE status = 'queued'
         ORDER BY created_at ASC, rowid ASC
         LIMIT 1
       )
         AND status = 'queued'
       RETURNING *`,
    )
    .get() as AnalyzedLinkRow | undefined;

  return row ?? null;
}

function persistChunksAndMetadataTx(
  db: Database.Database,
  linkId: string,
  userId: string,
  extraction: GeminiExtraction,
  embeddedChunks: EmbeddedChunk[],
): void {
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM note_chunks WHERE link_id = ?").run(linkId);

    const insertChunk = db.prepare("INSERT INTO note_chunks (link_id, user_id, section_title, chunk_text) VALUES (?, ?, ?, ?)");
    const insertVec = db.prepare("INSERT INTO note_chunks_vec (chunk_id, user_id, embedding) VALUES (?, ?, ?)");

    for (const chunk of embeddedChunks) {
      const chunkId = Number(insertChunk.run(linkId, userId, chunk.section_title, chunk.chunk_text).lastInsertRowid);
      insertVec.run(BigInt(chunkId), userId, chunk.embedding);
    }

    db.prepare(
      `UPDATE analyzed_links
       SET creator = ?, title = ?, category = ?, tags_json = ?, summary_tldr = ?, updated_at = datetime('now')
       WHERE id = ?`,
    ).run(extraction.creator, extraction.title, extraction.category, JSON.stringify(extraction.tags), extraction.tldr, linkId);
  });

  tx.immediate();
}

/**
 * Executes the full pipeline for a single claimed `analyzed_links` job.
 * Guarantees `/tmp` job workspace cleanup in `finally`.
 */
export async function processAnalyzedLinkJob(db: Database.Database, link: AnalyzedLinkRow, deps: LinkPipelineDeps): Promise<void> {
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
    persistChunksAndMetadataTx(db, link.id, link.user_id, extraction, embeddedChunks);

    const slug = sanitizePathSegment(extraction.title, link.id.slice(0, 8));
    let githubPath: string | null = null;
    let githubCommitSha: string | null = null;
    let megaFileId: string | null = null;

    const ghConn = db
      .prepare("SELECT encrypted_credentials, metadata_json FROM oauth_connections WHERE user_id = ? AND provider = 'github'")
      .get(link.user_id) as { encrypted_credentials: string | null; metadata_json: string } | undefined;

    if (ghConn?.encrypted_credentials) {
      const meta = JSON.parse(ghConn.metadata_json || "{}") as { repo?: string };
      if (meta.repo) {
        const ghResult = await pushGH({
          encryptedCredentials: ghConn.encrypted_credentials,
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

    const megaConn = db
      .prepare("SELECT encrypted_credentials, metadata_json FROM oauth_connections WHERE user_id = ? AND provider = 'mega'")
      .get(link.user_id) as { encrypted_credentials: string | null; metadata_json: string } | undefined;

    if (megaConn?.encrypted_credentials) {
      const meta = JSON.parse(megaConn.metadata_json || "{}") as { mega_folder?: string };
      const megaResult = await pushMega({
        encryptedCredentials: megaConn.encrypted_credentials,
        megaFolder: meta.mega_folder,
        fileName: `${slug}.md`,
        content: builtNote.markdown,
        encryptionKey: deps.encryptionKey,
      });
      megaFileId = megaResult.mega_file_id;
    }

    db.prepare(
      `UPDATE analyzed_links
       SET status = 'completed', github_path = ?, github_commit_sha = ?, mega_file_id = ?, error_message = NULL, updated_at = datetime('now')
       WHERE id = ?`,
    ).run(githubPath, githubCommitSha, megaFileId, link.id);

    await notify(
      db,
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

    db.prepare(
      `UPDATE analyzed_links
       SET status = 'failed', error_message = ?, updated_at = datetime('now')
       WHERE id = ?`,
    ).run(safeErrorMessage.slice(0, 1000), link.id);

    try {
      await notify(
        db,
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
    private readonly db: Database.Database,
    private readonly deps: LinkPipelineDeps,
    private readonly maxConcurrency = 3,
    private readonly pollIntervalMs = 2000,
  ) {}

  public start(): void {
    if (this.timer) return;
    this.isShuttingDown = false;
    this.timer = setInterval(() => {
      this.tick();
    }, this.pollIntervalMs);
    this.tick();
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

  public tick(): void {
    if (this.isShuttingDown) return;

    while (this.activeJobs.size < this.maxConcurrency) {
      const claimed = claimNextQueuedLink(this.db);
      if (!claimed) break;

      const jobPromise = processAnalyzedLinkJob(this.db, claimed, this.deps).finally(() => {
        this.activeJobs.delete(jobPromise);
      });
      this.activeJobs.add(jobPromise);
    }
  }
}
