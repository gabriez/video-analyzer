import type Database from "better-sqlite3";
import type { OpenRouterEmbeddingClientLike } from "../services/embeddingService.js";
import type { OpenRouterChatClientLike } from "../services/geminiService.js";
import type { IResumeDatabaseService } from "./database.js";
import type { Logger } from "./logger.js";

export interface AppOptions {
  bearerToken?: string;
  databaseService?: IResumeDatabaseService;
  logger?: Logger;
  sqliteDb?: Database.Database;
  databasePath?: string;
  internalServiceKey?: string;
  jwtSecret?: string;
  openRouterClient?: OpenRouterChatClientLike & OpenRouterEmbeddingClientLike;
  openRouterModel?: string;
  openRouterEmbeddingModel?: string;
}
