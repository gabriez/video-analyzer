import type { Request, Response } from "express";
import type { DataSource } from "typeorm";
import { z } from "zod";

import { OAuthConnectionRepository } from "../database/repositories/OAuthConnectionRepository.js";

import type { OpenRouterEmbeddingClientLike } from "../services/ai/embeddingService.js";
import type { OpenRouterChatClientLike } from "../services/ai/geminiService.js";
import { verifyAndConsumeToken } from "../services/linking/telegramLink.js";
import { ingestUserLink } from "../services/pipeline/linkIngestService.js";
import { queryUserNotesReadOnly, UnlinkedTelegramUserError } from "../services/rag/ragService.js";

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
  dataSource: DataSource;
  databasePath: string;
  openRouterClient: OpenRouterChatClientLike & OpenRouterEmbeddingClientLike;
  openRouterModel?: string;
  openRouterEmbeddingModel?: string;
}

/**
 * Handles internal service-to-service endpoints consumed by n8n.
 */
export class InternalController {
  private readonly connectionRepo: OAuthConnectionRepository;

  constructor(private readonly deps: InternalControllerDeps) {
    this.connectionRepo = new OAuthConnectionRepository(deps.dataSource);
  }

  verifyTelegram = async (req: Request, res: Response): Promise<void> => {
    const parsed = telegramVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid verification payload" });
      return;
    }

    const result = await verifyAndConsumeToken(this.deps.dataSource, parsed.data.token, parsed.data.telegram_chat_id);
    if (!result.ok) {
      res.status(400).json({ error: "Invalid or expired token" });
      return;
    }

    const connections = await this.connectionRepo.listByUser(result.userId);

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

  ingestLink = async (req: Request, res: Response): Promise<void> => {
    const parsed = ingestLinkSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid ingest payload" });
      return;
    }

    const tgConn = await this.connectionRepo.findByProviderAndExternalId("telegram", parsed.data.telegram_chat_id);

    if (!tgConn) {
      res.status(404).json({ error: "Telegram account not linked" });
      return;
    }

    const result = await ingestUserLink(this.deps.dataSource, tgConn.userId, parsed.data.raw_url, parsed.data.user_query);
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
