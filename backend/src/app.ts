import cors from "cors";
import express, { type Express, type NextFunction, type Request, type Response } from "express";

import { getConfig } from "./config.js";
import { logger as defaultLogger } from "./logger.js";
import { createRequestLoggerMiddleware, type RequestWithLogger } from "./middleware/requestLogger.js";
import { createApiRouter } from "./routes/index.js";
import { createOpenRouterClient } from "./services/ai/geminiService.js";
import type { AppOptions } from "./types/app.js";

export type { AppOptions } from "./types/app.js";

/**
 * Creates and configures the Express application instance.
 */
export function createApp(options: AppOptions = {}): Express {
  const app = express();
  const appLogger = options.logger ?? defaultLogger.child({ context: "API" });

  let corsOrigin = options.corsOrigin;
  if (!corsOrigin) {
    try {
      corsOrigin = getConfig().CORS_ORIGIN;
    } catch {
      corsOrigin = "http://localhost:3002";
    }
  }

  const allowedOrigins = corsOrigin
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const hasWildcard = allowedOrigins.includes("*");
  const explicitOrigins = allowedOrigins.filter((o) => o !== "*");

  app.use(
    cors({
      origin: hasWildcard
        ? true
        : (requestOrigin, callback) => {
            if (!requestOrigin || explicitOrigins.includes(requestOrigin)) {
              callback(null, true);
              return;
            }
            callback(null, false);
          },
      credentials: !hasWildcard,
    }),
  );
  app.use(createRequestLoggerMiddleware(appLogger));
  app.use(express.json());

  let token = options.bearerToken;
  if (!token) {
    try {
      token = getConfig().API_BEARER_TOKEN;
    } catch {
      token = "dummy-token";
    }
  }

  // Health and root check
  app.get("/", (_req: Request, res: Response) => {
    res.send("Hello World!");
  });

  const openRouterClient = options.openRouterClient ?? createOpenRouterClient("dummy-key");

  let extensionTokenTtlSeconds = options.extensionTokenTtlSeconds;
  if (extensionTokenTtlSeconds === undefined) {
    try {
      extensionTokenTtlSeconds = getConfig().EXTENSION_TOKEN_TTL_SECONDS;
    } catch {
      extensionTokenTtlSeconds = undefined;
    }
  }

  app.use(
    "/api",
    createApiRouter({
      bearerToken: token,
      databaseService: options.databaseService,
      dataSource: options.dataSource,
      databasePath: options.databasePath,
      internalServiceKey: options.internalServiceKey,
      jwtSecret: options.jwtSecret,
      extensionTokenTtlSeconds,
      encryptionKey: options.encryptionKey,
      githubConfig: options.githubConfig,
      frontendUrl: options.frontendUrl,
      telegramBotUsername: options.telegramBotUsername,
      openRouterClient,
      openRouterModel: options.openRouterModel,
      openRouterEmbeddingModel: options.openRouterEmbeddingModel,
    }),
  );

  // Global Error Handler
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const reqLogger = (req as RequestWithLogger).logger ?? appLogger;
    reqLogger.error(
      {
        err,
        method: req.method,
        url: req.originalUrl || req.url,
        ip: req.ip,
      },
      "Unhandled API error processing request",
    );
    res.status(500).json({ error: "Internal Server Error" });
  });

  return app;
}
