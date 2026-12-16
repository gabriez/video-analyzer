import type Database from "better-sqlite3";
import type { Request, Response } from "express";
import { z } from "zod";

import type { AuthenticatedRequest } from "../middleware/auth.js";
import { ingestUserLink, retryFailedLink } from "../services/linkIngestService.js";

const ingestVideoSchema = z.object({
  url: z.string().url(),
  user_query: z.string().optional(),
});

/**
 * Handles authenticated user video link ingestion, listing, and detail retrieval.
 */
export class LinksController {
  constructor(private readonly db: Database.Database) {}

  ingestVideo = (req: Request, res: Response): void => {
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

    const result = ingestUserLink(this.db, userId, parsed.data.url, parsed.data.user_query);
    res.status(result.httpStatus).json(result.body);
  };

  retry = (req: Request, res: Response): void => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const linkId = typeof req.params.id === "string" ? req.params.id : "";
    const result = retryFailedLink(this.db, userId, linkId);
    res.status(result.httpStatus).json(result.body);
  };

  list = (req: Request, res: Response): void => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? "20"), 10) || 20));
    const offset = (page - 1) * limit;

    const conditions: string[] = ["user_id = ?"];
    const params: unknown[] = [userId];

    if (typeof req.query.platform === "string" && req.query.platform.trim()) {
      conditions.push("platform = ?");
      params.push(req.query.platform.trim());
    }
    if (typeof req.query.category === "string" && req.query.category.trim()) {
      conditions.push("category = ?");
      params.push(req.query.category.trim());
    }
    if (typeof req.query.status === "string" && req.query.status.trim()) {
      conditions.push("status = ?");
      params.push(req.query.status.trim());
    }
    if (typeof req.query.tag === "string" && req.query.tag.trim()) {
      conditions.push("tags_json LIKE ?");
      params.push(`%${JSON.stringify(req.query.tag.trim())}%`);
    }
    if (typeof req.query.search === "string" && req.query.search.trim()) {
      conditions.push("(title LIKE ? OR summary_tldr LIKE ? OR canonical_url LIKE ?)");
      const q = `%${req.query.search.trim()}%`;
      params.push(q, q, q);
    }

    const whereClause = conditions.join(" AND ");
    const totalRow = this.db.prepare(`SELECT COUNT(*) AS total FROM analyzed_links WHERE ${whereClause}`).get(...params) as { total: number };
    const items = this.db
      .prepare(
        `SELECT id, platform, canonical_url, creator, title, category, tags_json, summary_tldr, github_path, github_commit_sha, mega_file_id, status, error_message, created_at, updated_at
         FROM analyzed_links
         WHERE ${whereClause}
         ORDER BY created_at DESC, rowid DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset);

    res.status(200).json({
      items,
      pagination: {
        page,
        limit,
        total: totalRow.total,
      },
    });
  };

  getById = (req: Request, res: Response): void => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const link = this.db.prepare("SELECT * FROM analyzed_links WHERE id = ? AND user_id = ?").get(req.params.id, userId) as
      | Record<string, unknown>
      | undefined;

    if (!link) {
      res.status(404).json({ error: "Link not found" });
      return;
    }

    const chunks = this.db
      .prepare("SELECT id, section_title, chunk_text FROM note_chunks WHERE link_id = ? AND user_id = ? ORDER BY id ASC")
      .all(req.params.id, userId) as Array<{ id: number; section_title: string; chunk_text: string }>;

    const markdownPreview = chunks.map((c) => `## ${c.section_title}\n\n${c.chunk_text}`).join("\n\n");

    res.status(200).json({
      link,
      chunks,
      markdown_preview: markdownPreview,
    });
  };
}
