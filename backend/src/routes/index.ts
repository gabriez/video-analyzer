import { Router } from "express";
import type { DataSource } from "typeorm";
import type { OpenRouterEmbeddingClientLike } from "../services/ai/embeddingService.js";
import type { OpenRouterChatClientLike } from "../services/ai/geminiService.js";
import { getResumeDatabaseService } from "../services/database/resumeDatabaseService.js";
import type { GitHubOAuthConfig } from "../services/linking/githubOAuth.js";
import type { IResumeDatabaseService } from "../types/database.js";
import { createAnalyzeRouter } from "./analyzeRoutes.js";
import { createUserAuthRouter } from "./authRoutes.js";
import { createConnectionsRouter } from "./connectionsRoutes.js";
import { createInternalRouter } from "./internalRoutes.js";
import { createLinksRouter } from "./linksRoutes.js";

export interface ApiRouterOptions {
  bearerToken: string;
  databaseService?: IResumeDatabaseService;
  dataSource?: DataSource;
  databasePath?: string;
  internalServiceKey?: string;
  jwtSecret?: string;
  extensionTokenTtlSeconds?: number;
  encryptionKey?: string;
  githubConfig?: GitHubOAuthConfig;
  frontendUrl?: string;
  telegramBotUsername?: string;
  openRouterClient: OpenRouterChatClientLike & OpenRouterEmbeddingClientLike;
  openRouterModel?: string;
  openRouterEmbeddingModel?: string;
}

/**
 * Centralizes all `/api/v1` route registrations.
 */
export function createApiRouter(options: ApiRouterOptions): Router {
  const router = Router();
  const v1Router = Router();
  const databaseService = options.databaseService ?? getResumeDatabaseService();

  v1Router.use("/", createAnalyzeRouter(options.bearerToken, databaseService));

  if (options.dataSource && options.jwtSecret && options.internalServiceKey && options.databasePath) {
    v1Router.use("/auth", createUserAuthRouter(options.dataSource, options.jwtSecret, options.extensionTokenTtlSeconds));
    v1Router.use(
      "/",
      createInternalRouter({
        dataSource: options.dataSource,
        databasePath: options.databasePath,
        internalServiceKey: options.internalServiceKey,
        openRouterClient: options.openRouterClient,
        openRouterModel: options.openRouterModel,
        openRouterEmbeddingModel: options.openRouterEmbeddingModel,
      }),
    );
    v1Router.use(
      "/links",
      createLinksRouter(options.dataSource, options.jwtSecret, {
        databasePath: options.databasePath,
        openRouterClient: options.openRouterClient,
        openRouterModel: options.openRouterModel,
        openRouterEmbeddingModel: options.openRouterEmbeddingModel,
      }),
    );

    if (options.encryptionKey) {
      v1Router.use(
        "/connections",
        createConnectionsRouter({
          dataSource: options.dataSource,
          jwtSecret: options.jwtSecret,
          encryptionKey: options.encryptionKey,
          githubConfig: options.githubConfig,
          frontendUrl: options.frontendUrl,
          telegramBotUsername: options.telegramBotUsername,
        }),
      );
    }
  }

  router.use("/v1", v1Router);

  return router;
}

export * from "./analyzeRoutes.js";
export * from "./authRoutes.js";
export * from "./connectionsRoutes.js";
export * from "./internalRoutes.js";
export * from "./linksRoutes.js";
