import type Database from "better-sqlite3";
import { type Request, type Response, Router } from "express";
import { z } from "zod";

import { requireInternalServiceKey } from "../middleware/auth.js";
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

    const tgConn = deps.db
      .prepare("SELECT user_id FROM oauth_connections WHERE provider = 'telegram' AND external_id = ?")
      .get(parsed.data.telegram_chat_id) as { user_id: string } | undefined;

    if (!tgConn) {
      res.status(404).json({ error: "Telegram account not linked" });
      return;
    }

    const result = ingestUserLink(deps.db, tgConn.user_id, parsed.data.raw_url, parsed.data.user_query);
    res.status(result.httpStatus).json(result.body);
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
