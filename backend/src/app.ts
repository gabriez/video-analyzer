import express, { type Express, type NextFunction, type Request, type Response } from "express";

import { getConfig } from "./config.js";
import { logger as defaultLogger } from "./logger.js";
import { createRequestLoggerMiddleware, type RequestWithLogger } from "./middleware/requestLogger.js";
import { createUserAuthRouter } from "./routes/authRoutes.js";
import { createConnectionsRouter } from "./routes/connectionsRoutes.js";
import { createApiRouter } from "./routes/index.js";
import { createInternalRouter } from "./routes/internalRoutes.js";
import { createLinksRouter } from "./routes/linksRoutes.js";
import { createOpenRouterClient } from "./services/geminiService.js";
import type { AppOptions } from "./types/app.js";

export type { AppOptions } from "./types/app.js";

/**
 * Creates and configures the Express application instance.
 */
export function createApp(options: AppOptions = {}): Express {
  const app = express();
  const appLogger = options.logger ?? defaultLogger.child({ context: "API" });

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

  // Legacy v1 API Routes
  app.use("/api", createApiRouter(token, options.databaseService));

  // New SQLite-backed API Routes (Internal n8n, Portal Auth, Dashboard)
  if (options.sqliteDb && options.jwtSecret && options.internalServiceKey && options.databasePath) {
    const openRouterClient = options.openRouterClient ?? createOpenRouterClient("dummy-key");
    app.use("/api/auth", createUserAuthRouter(options.sqliteDb, options.jwtSecret));
    app.use(
      "/api",
      createInternalRouter({
        db: options.sqliteDb,
        databasePath: options.databasePath,
        internalServiceKey: options.internalServiceKey,
        openRouterClient,
        openRouterModel: options.openRouterModel,
        openRouterEmbeddingModel: options.openRouterEmbeddingModel,
      }),
    );
    app.use("/api/links", createLinksRouter(options.sqliteDb, options.jwtSecret));
    if (options.encryptionKey) {
      app.use(
        "/api/connections",
        createConnectionsRouter({
          db: options.sqliteDb,
          jwtSecret: options.jwtSecret,
          encryptionKey: options.encryptionKey,
          githubConfig: options.githubConfig,
          telegramBotUsername: options.telegramBotUsername,
        }),
      );
    }
  }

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
