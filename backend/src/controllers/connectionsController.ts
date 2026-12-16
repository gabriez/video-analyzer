import type { Request, Response } from "express";
import type { DataSource } from "typeorm";
import { z } from "zod";

import { OAuthConnectionRepository } from "../database/repositories/OAuthConnectionRepository.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import { buildGitHubAuthUrl, type GitHubOAuthConfig, handleGitHubCallback, setGitHubTargetRepo } from "../services/linking/githubOAuth.js";
import { linkMegaAccount } from "../services/linking/megaLink.js";
import { generateTelegramLinkToken } from "../services/linking/telegramLink.js";

export interface ConnectionsControllerDeps {
  dataSource: DataSource;
  jwtSecret: string;
  encryptionKey: string;
  githubConfig?: GitHubOAuthConfig;
  frontendUrl?: string;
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

/**
 * Handles GitHub, Mega Sync, and Telegram account linking endpoints.
 */
export class ConnectionsController {
  private readonly connectionRepo: OAuthConnectionRepository;

  constructor(private readonly deps: ConnectionsControllerDeps) {
    this.connectionRepo = new OAuthConnectionRepository(deps.dataSource);
  }

  getStatus = async (req: Request, res: Response): Promise<void> => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const rows = await this.connectionRepo.listByUser(userId);

    const byProvider = new Map<string, Record<string, unknown>>();
    for (const row of rows) {
      try {
        byProvider.set(row.provider, row.metadataJson ? (JSON.parse(row.metadataJson) as Record<string, unknown>) : {});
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
  };

  getGitHubAuthUrl = (req: Request, res: Response): void => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    if (!this.deps.githubConfig?.clientId || !this.deps.githubConfig.callbackUrl) {
      res.status(503).json({ error: "GitHub OAuth is not configured" });
      return;
    }

    const { url } = buildGitHubAuthUrl(userId, this.deps.githubConfig);
    res.status(200).json({ url });
  };

  private resolveFrontendBase(req: Request): string {
    if (this.deps.frontendUrl) {
      return this.deps.frontendUrl.replace(/\/$/, "");
    }
    const forwardedHost = req.headers["x-forwarded-host"];
    if (typeof forwardedHost === "string" && forwardedHost.trim()) {
      const proto = typeof req.headers["x-forwarded-proto"] === "string" ? req.headers["x-forwarded-proto"] : "https";
      return `${proto}://${forwardedHost.split(",")[0]?.trim()}`;
    }
    if (this.deps.githubConfig?.callbackUrl) {
      try {
        return new URL(this.deps.githubConfig.callbackUrl).origin;
      } catch {
        // Fallback to localhost
      }
    }
    return "http://localhost:3002";
  }

  handleGitHubCallback = async (req: Request, res: Response): Promise<void> => {
    const frontendBase = this.resolveFrontendBase(req);
    if (!this.deps.githubConfig) {
      res.redirect(`${frontendBase}/settings?github=error&reason=not_configured`);
      return;
    }
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (!code || !state) {
      res.redirect(`${frontendBase}/settings?github=error&reason=missing_params`);
      return;
    }

    try {
      await handleGitHubCallback(this.deps.dataSource, { code, state }, this.deps.githubConfig);
      res.redirect(`${frontendBase}/settings?github=connected`);
    } catch (err) {
      const reason = err instanceof Error ? err.message : "oauth_failed";
      console.error("[GitHub OAuth Callback Error]", err);
      res.redirect(`${frontendBase}/settings?github=error&reason=${encodeURIComponent(reason)}`);
    }
  };

  setGitHubRepo = async (req: Request, res: Response): Promise<void> => {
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
      await setGitHubTargetRepo(this.deps.dataSource, userId, parsed.data.repo);
      res.status(200).json({ repo: parsed.data.repo });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : "GitHub connection not found" });
    }
  };

  linkMega = async (req: Request, res: Response): Promise<void> => {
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
      const result = await linkMegaAccount(this.deps.dataSource, {
        userId,
        email: parsed.data.email,
        password: parsed.data.password,
        secondFactorCode: parsed.data.secondFactorCode,
        megaFolder: parsed.data.megaFolder,
        encryptionKey: this.deps.encryptionKey,
      });
      res.status(200).json({ connected: true, megaFolder: result.megaFolder });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to link Mega account" });
    }
  };

  generateTelegramToken = async (req: Request, res: Response): Promise<void> => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const botUsername = this.deps.telegramBotUsername || "VideoVaultBot";
    const result = await generateTelegramLinkToken(this.deps.dataSource, userId, botUsername);
    res.status(200).json({ deepLink: result.deepLink, expiresAt: result.expiresAt });
  };
}
