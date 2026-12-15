import type Database from "better-sqlite3";
import { type Request, type Response, Router } from "express";
import { z } from "zod";

import { type AuthenticatedRequest, requireUserAuth } from "../middleware/auth.js";
import { buildGitHubAuthUrl, type GitHubOAuthConfig, handleGitHubCallback, setGitHubTargetRepo } from "../services/linking/githubOAuth.js";
import { linkMegaAccount } from "../services/linking/megaLink.js";
import { generateTelegramLinkToken } from "../services/linking/telegramLink.js";

export interface ConnectionsRouterDeps {
  db: Database.Database;
  jwtSecret: string;
  encryptionKey: string;
  githubConfig?: GitHubOAuthConfig;
  telegramBotUsername?: string;
}

const repoSchema = z.object({
  repo: z.string().regex(/^[^/\s]+\/[^/\s]+$/, "Repository must be in owner/repo format"),
});

const megaSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  secondFactorCode: z.string().optional(),
  megaFolder: z.string().min(1).optional(),
});

export function createConnectionsRouter(deps: ConnectionsRouterDeps): Router {
  const router = Router();
  const userAuth = requireUserAuth(deps.jwtSecret);

  router.get("/", userAuth, (req: Request, res: Response) => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const rows = deps.db.prepare("SELECT provider, metadata_json FROM oauth_connections WHERE user_id = ?").all(userId) as Array<{
      provider: string;
      metadata_json: string | null;
    }>;

    const byProvider = new Map<string, Record<string, unknown>>();
    for (const row of rows) {
      try {
        byProvider.set(row.provider, row.metadata_json ? (JSON.parse(row.metadata_json) as Record<string, unknown>) : {});
      } catch {
        byProvider.set(row.provider, {});
      }
    }

    const ghMeta = byProvider.get("github");
    const megaMeta = byProvider.get("mega");

    res.status(200).json({
      github: {
        connected: byProvider.has("github"),
        repo: typeof ghMeta?.repo === "string" ? ghMeta.repo : null,
      },
      mega: {
        connected: byProvider.has("mega"),
        megaFolder: typeof megaMeta?.mega_folder === "string" ? megaMeta.mega_folder : "/VideoNotes",
      },
      telegram: {
        connected: byProvider.has("telegram"),
      },
    });
  });

  router.get("/github/auth-url", userAuth, (req: Request, res: Response) => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    if (!deps.githubConfig?.clientId || !deps.githubConfig.callbackUrl) {
      res.status(503).json({ error: "GitHub OAuth is not configured" });
      return;
    }

    const { url } = buildGitHubAuthUrl(userId, deps.githubConfig);
    res.status(200).json({ url });
  });

  router.get("/github/callback", async (req: Request, res: Response) => {
    if (!deps.githubConfig) {
      res.status(503).json({ error: "GitHub OAuth is not configured" });
      return;
    }
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (!code || !state) {
      res.status(400).json({ error: "Missing code or state" });
      return;
    }

    try {
      await handleGitHubCallback(deps.db, { code, state }, deps.githubConfig);
      res.redirect("/settings?github=connected");
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "GitHub OAuth failed" });
    }
  });

  router.put("/github/repo", userAuth, (req: Request, res: Response) => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const parsed = repoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid repository format (expected owner/repo)" });
      return;
    }
    try {
      setGitHubTargetRepo(deps.db, userId, parsed.data.repo);
      res.status(200).json({ repo: parsed.data.repo });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : "GitHub connection not found" });
    }
  });

  router.post("/mega", userAuth, async (req: Request, res: Response) => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const parsed = megaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid Mega credentials payload" });
      return;
    }
    try {
      const result = await linkMegaAccount(deps.db, {
        userId,
        email: parsed.data.email,
        password: parsed.data.password,
        secondFactorCode: parsed.data.secondFactorCode,
        megaFolder: parsed.data.megaFolder,
        encryptionKey: deps.encryptionKey,
      });
      res.status(200).json({ connected: true, megaFolder: result.megaFolder });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to link Mega account" });
    }
  });

  router.post("/telegram/token", userAuth, (req: Request, res: Response) => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const botUsername = deps.telegramBotUsername || "VideoVaultBot";
    const result = generateTelegramLinkToken(deps.db, userId, botUsername);
    res.status(200).json({ deepLink: result.deepLink, expiresAt: result.expiresAt });
  });

  return router;
}
