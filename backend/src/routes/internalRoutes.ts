import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { type Request, type Response, Router } from "express";
import { z } from "zod";

import { requireInternalServiceKey } from "../middleware/auth.js";
import type { OpenRouterEmbeddingClientLike } from "../services/embeddingService.js";
import type { OpenRouterChatClientLike } from "../services/geminiService.js";
import { verifyAndConsumeToken } from "../services/linking/telegramLink.js";
import { queryUserNotesReadOnly, UnlinkedTelegramUserError } from "../services/ragService.js";
import { canonicalizeMediaUrl } from "../utils/urlCanonicalizer.js";

const telegramVerifySchema = z.object({
  token: z.string().min(1),
  telegram_chat_id: z.union([z.string().min(1), z.number()]).transform((v) => String(v)),
});

const ingestLinkSchema = z.object({
  telegram_chat_id: z.union([z.string().min(1), z.number()]).transform((v) => String(v)),
  raw_url: z.string().url(),
  user_query: z.string().optional(),
});

const queryNotesSchema = z.object({
  telegram_chat_id: z.union([z.string().min(1), z.number()]).transform((v) => String(v)),
  question: z.string().min(1).max(1000),
});

function sanitizeUserQuery(raw?: string): string | null {
  if (!raw) return null;
  // Strip ASCII control characters (0x00-0x1F, 0x7F) without using control chars in regex literal
  const stripped = [...raw]
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join("")
    .trim();

  if (!stripped) return null;
  if (stripped.length > 500) {
    throw new Error("user_query exceeds maximum length of 500 characters");
  }
  return stripped;
}

export interface InternalRoutesDeps {
  db: Database.Database;
  databasePath: string;
  internalServiceKey: string;
  openRouterClient: OpenRouterChatClientLike & OpenRouterEmbeddingClientLike;
  openRouterModel?: string;
  openRouterEmbeddingModel?: string;
}

export function createInternalRouter(deps: InternalRoutesDeps): Router {
  const router = Router();
  const internalAuth = requireInternalServiceKey(deps.internalServiceKey);

  router.post("/auth/telegram/verify", internalAuth, (req: Request, res: Response) => {
    const parsed = telegramVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request payload" });
      return;
    }

    const result = verifyAndConsumeToken(deps.db, parsed.data.token, parsed.data.telegram_chat_id);
    if (!result.ok) {
      res.status(401).json({ error: "Invalid or expired Telegram link token" });
      return;
    }

    const providers = deps.db
      .prepare("SELECT provider FROM oauth_connections WHERE user_id = ? AND provider IN ('github', 'mega')")
      .all(result.userId) as Array<{ provider: string }>;

    const connectedSet = new Set(providers.map((p) => p.provider));
    res.status(200).json({
      ok: true,
      user_id: result.userId,
      connections: {
        github: connectedSet.has("github"),
        mega: connectedSet.has("mega"),
      },
    });
  });

  router.post("/links/ingest", internalAuth, (req: Request, res: Response) => {
    const parsed = ingestLinkSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid ingest payload" });
      return;
    }

    let sanitizedQuery: string | null = null;
    try {
      sanitizedQuery = sanitizeUserQuery(parsed.data.user_query);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Invalid user_query" });
      return;
    }

    const tgConn = deps.db
      .prepare("SELECT user_id FROM oauth_connections WHERE provider = 'telegram' AND external_id = ?")
      .get(parsed.data.telegram_chat_id) as { user_id: string } | undefined;

    if (!tgConn) {
      res.status(404).json({ error: "Telegram account not linked" });
      return;
    }

    let platform: string;
    let canonicalUrl: string;
    try {
      const canonicalized = canonicalizeMediaUrl(parsed.data.raw_url);
      platform = canonicalized.platform;
      canonicalUrl = canonicalized.canonicalUrl;
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Invalid URL" });
      return;
    }

    const existing = deps.db
      .prepare("SELECT id, status FROM analyzed_links WHERE user_id = ? AND canonical_url = ?")
      .get(tgConn.user_id, canonicalUrl) as { id: string; status: string } | undefined;

    if (existing) {
      if (existing.status === "failed") {
        deps.db
          .prepare(
            `UPDATE analyzed_links
             SET status = 'queued', error_message = NULL, user_query = COALESCE(?, user_query), updated_at = datetime('now')
             WHERE id = ?`,
          )
          .run(sanitizedQuery, existing.id);

        res.status(202).json({ link_id: existing.id, status: "queued", retried: true });
        return;
      }

      res.status(200).json({ link_id: existing.id, status: existing.status, deduplicated: true });
      return;
    }

    const linkId = crypto.randomUUID();
    deps.db
      .prepare(
        `INSERT INTO analyzed_links (id, user_id, platform, canonical_url, user_query, status)
         VALUES (?, ?, ?, ?, ?, 'queued')`,
      )
      .run(linkId, tgConn.user_id, platform, canonicalUrl, sanitizedQuery);

    res.status(202).json({ link_id: linkId, status: "queued" });
  });

  router.post("/notes/query", internalAuth, async (req: Request, res: Response) => {
    const parsed = queryNotesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid query payload" });
      return;
    }

    try {
      const result = await queryUserNotesReadOnly(deps.databasePath, {
        telegramChatId: parsed.data.telegram_chat_id,
        question: parsed.data.question,
        openRouterClient: deps.openRouterClient,
        model: deps.openRouterModel,
        embeddingModel: deps.openRouterEmbeddingModel,
      });

      res.status(200).json(result);
    } catch (error) {
      if (error instanceof UnlinkedTelegramUserError) {
        res.status(404).json({ error: error.message });
        return;
      }
      throw error;
    }
  });

  return router;
}
