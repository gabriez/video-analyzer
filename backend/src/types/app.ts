import type { DataSource } from "typeorm";
import type { OpenRouterEmbeddingClientLike } from "../services/ai/embeddingService.js";
import type { OpenRouterChatClientLike } from "../services/ai/geminiService.js";
import type { GitHubOAuthConfig } from "../services/linking/githubOAuth.js";
import type { IResumeDatabaseService } from "./database.js";
import type { Logger } from "./logger.js";

export interface AppOptions {
  bearerToken?: string;
  corsOrigin?: string;
  frontendUrl?: string;
  databaseService?: IResumeDatabaseService;
  logger?: Logger;
  dataSource?: DataSource;
  databasePath?: string;
  internalServiceKey?: string;
  jwtSecret?: string;
  extensionTokenTtlSeconds?: number;
  encryptionKey?: string;
  githubConfig?: GitHubOAuthConfig;
  telegramBotUsername?: string;
  openRouterClient?: OpenRouterChatClientLike & OpenRouterEmbeddingClientLike;
  openRouterModel?: string;
  openRouterEmbeddingModel?: string;
}
