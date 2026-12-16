import type Database from "better-sqlite3";
import type { OpenRouterEmbeddingClientLike } from "../services/embeddingService.js";
import type { OpenRouterChatClientLike } from "../services/geminiService.js";
import type { GitHubOAuthConfig } from "../services/linking/githubOAuth.js";
import type { IResumeDatabaseService } from "./database.js";
import type { Logger } from "./logger.js";

export interface AppOptions {
  bearerToken?: string;
  corsOrigin?: string;
  frontendUrl?: string;
  databaseService?: IResumeDatabaseService;
  logger?: Logger;
  sqliteDb?: Database.Database;
  databasePath?: string;
  internalServiceKey?: string;
  jwtSecret?: string;
  encryptionKey?: string;
  githubConfig?: GitHubOAuthConfig;
  telegramBotUsername?: string;
  openRouterClient?: OpenRouterChatClientLike & OpenRouterEmbeddingClientLike;
  openRouterModel?: string;
  openRouterEmbeddingModel?: string;
}
