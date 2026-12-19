import type { Request, Response } from "express";
import type { DataSource } from "typeorm";
import { z } from "zod";

import type { AnalyzedLinkStatus } from "../database/entities/AnalyzedLinkEntity.js";
import { AnalyzedLinkRepository } from "../database/repositories/AnalyzedLinkRepository.js";
import { NoteChunkRepository } from "../database/repositories/NoteChunkRepository.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import type { OpenRouterEmbeddingClientLike } from "../services/ai/embeddingService.js";
import type { OpenRouterChatClientLike } from "../services/ai/geminiService.js";
import { ingestUserLink, retryFailedLink } from "../services/pipeline/linkIngestService.js";
import { queryNotesByUserIdReadOnly } from "../services/rag/ragService.js";

export const MAX_BATCH_INGEST_URLS = 20;

const ingestVideoSchema = z.object({
  url: z.string().url(),
  user_query: z.string().optional(),
});

const ingestBatchSchema = z.object({
  urls: z.array(z.string().trim().min(1)).min(1).max(MAX_BATCH_INGEST_URLS),
});

export type BatchIngestItemStatus = "queued" | "deduplicated" | "invalid" | "error";

export interface BatchIngestItemResult {
  url: string;
  status: BatchIngestItemStatus;
  link_id?: string;
  deduplicated?: boolean;
  error?: string;
}

const queryNotesSchema = z.object({
  question: z.string().trim().min(1, "Question is required").max(1000, "Question is too long"),
});

export interface LinksRagDeps {
  databasePath: string;
  openRouterClient: OpenRouterChatClientLike & OpenRouterEmbeddingClientLike;
  openRouterModel?: string;
  openRouterEmbeddingModel?: string;
}

interface LinksCursorPayload {
  created_at: string;
  id: string;
}

function encodeLinksCursor(payload: LinksCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodeLinksCursor(rawCursor: string): LinksCursorPayload | null {
  try {
    const parsed = JSON.parse(Buffer.from(rawCursor, "base64url").toString("utf8")) as Partial<LinksCursorPayload>;
    if (typeof parsed.created_at === "string" && typeof parsed.id === "string" && parsed.id.length > 0) {
      return { created_at: parsed.created_at, id: parsed.id };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Handles authenticated user video link ingestion, listing, and detail retrieval.
 */
export class LinksController {
  private readonly linkRepo: AnalyzedLinkRepository;
  private readonly chunkRepo: NoteChunkRepository;

  constructor(
    private readonly dataSource: DataSource,
    private readonly ragDeps?: LinksRagDeps,
  ) {
    this.linkRepo = new AnalyzedLinkRepository(dataSource);
    this.chunkRepo = new NoteChunkRepository(dataSource);
  }

  ingestVideo = async (req: Request, res: Response): Promise<void> => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const parsed = ingestVideoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid video URL payload" });
      return;
    }

    const result = await ingestUserLink(this.dataSource, userId, parsed.data.url, parsed.data.user_query);
    res.status(result.httpStatus).json(result.body);
  };

  ingestBatch = async (req: Request, res: Response): Promise<void> => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const parsed = ingestBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: `Invalid batch ingest payload (expected 1-${MAX_BATCH_INGEST_URLS} non-empty URL strings)` });
      return;
    }

    const results: BatchIngestItemResult[] = [];
    let queuedCount = 0;
    let deduplicatedCount = 0;
    let failedCount = 0;

    for (const rawUrl of parsed.data.urls) {
      try {
        const result = await ingestUserLink(this.dataSource, userId, rawUrl);
        if (result.httpStatus === 202) {
          queuedCount += 1;
          results.push({
            url: rawUrl,
            status: "queued",
            link_id: result.body.link_id,
            deduplicated: false,
          });
        } else if (result.httpStatus === 200) {
          deduplicatedCount += 1;
          results.push({
            url: rawUrl,
            status: "deduplicated",
            link_id: result.body.link_id,
            deduplicated: true,
          });
        } else {
          failedCount += 1;
          results.push({
            url: rawUrl,
            status: "invalid",
            error: result.body.error,
          });
        }
      } catch (err) {
        failedCount += 1;
        results.push({
          url: rawUrl,
          status: "error",
          error: err instanceof Error ? err.message : "Failed to ingest URL",
        });
      }
    }

    const allDeduplicated = results.length > 0 && queuedCount === 0 && failedCount === 0 && deduplicatedCount === results.length;
    const httpStatus = queuedCount > 0 ? 202 : 200;

    res.status(httpStatus).json({
      results,
      queuedCount,
      deduplicatedCount,
      failedCount,
      allDeduplicated,
    });
  };

  retry = async (req: Request, res: Response): Promise<void> => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const linkId = typeof req.params.id === "string" ? req.params.id : "";
    const result = await retryFailedLink(this.dataSource, userId, linkId);
    res.status(result.httpStatus).json(result.body);
  };

  list = async (req: Request, res: Response): Promise<void> => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const rawCursor = typeof req.query.cursor === "string" && req.query.cursor.trim() ? req.query.cursor.trim() : null;
    const cursor = rawCursor ? decodeLinksCursor(rawCursor) : null;
    if (rawCursor && !cursor) {
      res.status(400).json({ error: "Invalid cursor" });
      return;
    }

    const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? "20"), 10) || 20));

    const result = await this.linkRepo.listByUser(userId, {
      page,
      limit,
      cursor: cursor ? { createdAt: cursor.created_at, id: cursor.id } : null,
      platform: typeof req.query.platform === "string" ? req.query.platform : undefined,
      category: typeof req.query.category === "string" ? req.query.category : undefined,
      status: typeof req.query.status === "string" && req.query.status.trim() ? (req.query.status.trim() as AnalyzedLinkStatus) : undefined,
      tag: typeof req.query.tag === "string" ? req.query.tag : undefined,
      search: typeof req.query.search === "string" ? req.query.search : undefined,
    });

    const items = result.items.map((link) => ({
      id: link.id,
      platform: link.platform,
      canonical_url: link.canonicalUrl,
      creator: link.creator,
      title: link.title,
      category: link.category,
      tags_json: link.tagsJson,
      summary_tldr: link.summaryTldr,
      github_path: link.githubPath,
      github_commit_sha: link.githubCommitSha,
      mega_file_id: link.megaFileId,
      status: link.status,
      error_message: link.errorMessage,
      created_at: link.createdAt,
      updated_at: link.updatedAt,
    }));

    const nextCursor = result.nextCursor ? encodeLinksCursor({ created_at: result.nextCursor.createdAt, id: result.nextCursor.id }) : null;

    res.status(200).json({
      items,
      pagination: {
        page,
        limit,
        total: result.total,
        has_more: result.hasMore,
        next_cursor: nextCursor,
      },
    });
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const linkId = typeof req.params.id === "string" ? req.params.id : "";
    const link = await this.linkRepo.findByIdForUser(linkId, userId);

    if (!link) {
      res.status(404).json({ error: "Link not found" });
      return;
    }

    const chunkEntities = await this.chunkRepo.findByLinkIdForUser(linkId, userId);
    const chunks = chunkEntities.map((c) => ({
      id: c.id,
      section_title: c.sectionTitle,
      chunk_text: c.chunkText,
    }));

    const markdownPreview = chunks.map((c) => `## ${c.section_title}\n\n${c.chunk_text}`).join("\n\n");

    res.status(200).json({
      link: {
        id: link.id,
        user_id: link.userId,
        platform: link.platform,
        canonical_url: link.canonicalUrl,
        user_query: link.userQuery,
        creator: link.creator,
        title: link.title,
        category: link.category,
        tags_json: link.tagsJson,
        summary_tldr: link.summaryTldr,
        github_path: link.githubPath,
        github_commit_sha: link.githubCommitSha,
        mega_file_id: link.megaFileId,
        status: link.status,
        error_message: link.errorMessage,
        created_at: link.createdAt,
        updated_at: link.updatedAt,
      },
      chunks,
      markdown_preview: markdownPreview,
    });
  };

  query = async (req: Request, res: Response): Promise<void> => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    if (!this.ragDeps) {
      res.status(503).json({ error: "RAG query service is not configured" });
      return;
    }

    const parsed = queryNotesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid query payload", details: parsed.error.issues });
      return;
    }

    const result = await queryNotesByUserIdReadOnly(this.ragDeps.databasePath, {
      userId,
      question: parsed.data.question,
      openRouterClient: this.ragDeps.openRouterClient,
      model: this.ragDeps.openRouterModel,
      embeddingModel: this.ragDeps.openRouterEmbeddingModel,
    });

    res.status(200).json(result);
  };
}
