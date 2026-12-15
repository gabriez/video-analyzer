import type Database from "better-sqlite3";
import type { Request, Response } from "express";
import { z } from "zod";

import type { OpenRouterEmbeddingClientLike } from "../services/embeddingService.js";
import type { OpenRouterChatClientLike } from "../services/geminiService.js";
import { ingestUserLink } from "../services/linkIngestService.js";
import { verifyAndConsumeToken } from "../services/linking/telegramLink.js";
import { queryUserNotesReadOnly, UnlinkedTelegramUserError } from "../services/ragService.js";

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

export interface InternalControllerDeps {
  db: Database.Database;
  databasePath: string;
  openRouterClient: OpenRouterChatClientLike & OpenRouterEmbeddingClientLike;
  openRouterModel?: string;
  openRouterEmbeddingModel?: string;
}

/**
 * Handles internal service-to-service endpoints consumed by n8n.
 */
export class InternalController {
  constructor(private readonly deps: InternalControllerDeps) {}

  verifyTelegram = (req: Request, res: Response): void => {
    const parsed = telegramVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid verification payload" });
      return;
    }

    const result = verifyAndConsumeToken(this.deps.db, parsed.data.token, parsed.data.telegram_chat_id);
    if (!result.ok) {
      res.status(400).json({ error: "Invalid or expired token" });
      return;
    }

    const connections = this.deps.db.prepare("SELECT provider FROM oauth_connections WHERE user_id = ?").all(result.userId) as Array<{
      provider: string;
    }>;

    const providers = new Set(connections.map((c) => c.provider));
    res.status(200).json({
      ok: true,
      user_id: result.userId,
      connections: {
        github: providers.has("github"),
        mega: providers.has("mega"),
        telegram: providers.has("telegram"),
      },
    });
  };

  ingestLink = (req: Request, res: Response): void => {
    const parsed = ingestLinkSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid ingest payload" });
      return;
    }

    const tgConn = this.deps.db
      .prepare("SELECT user_id FROM oauth_connections WHERE provider = 'telegram' AND external_id = ?")
      .get(parsed.data.telegram_chat_id) as { user_id: string } | undefined;

    if (!tgConn) {
      res.status(404).json({ error: "Telegram account not linked" });
      return;
    }

    const result = ingestUserLink(this.deps.db, tgConn.user_id, parsed.data.raw_url, parsed.data.user_query);
    res.status(result.httpStatus).json(result.body);
  };

  queryNotes = async (req: Request, res: Response): Promise<void> => {
    const parsed = queryNotesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid query payload" });
      return;
    }

    try {
      const result = await queryUserNotesReadOnly(this.deps.databasePath, {
        telegramChatId: parsed.data.telegram_chat_id,
        question: parsed.data.question,
        openRouterClient: this.deps.openRouterClient,
        model: this.deps.openRouterModel,
        embeddingModel: this.deps.openRouterEmbeddingModel,
      });

      res.status(200).json(result);
    } catch (err) {
      if (err instanceof UnlinkedTelegramUserError) {
        res.status(404).json({ error: err.message });
        return;
      }
      throw err;
    }
  };
}
