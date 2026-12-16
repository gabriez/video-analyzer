import { createApp } from "./app.js";
import { getConfig } from "./config.js";
import AppDataSource, { createSqliteDataSource, initializeDatabase } from "./database/appDataSource.js";
import { createReadWriteDb } from "./database/sqlite.js";
import { logger } from "./logger.js";
import { createOpenRouterClient } from "./services/ai/geminiService.js";

const main = async () => {
  const config = getConfig();
  const apiLogger = logger.child({ context: "API" });

  const sqliteDb = createReadWriteDb(config.DATABASE_PATH);

  const dataSource = createSqliteDataSource(config.DATABASE_PATH);
  await dataSource.initialize();

  const openRouterClient = createOpenRouterClient(config.OPENROUTER_API_KEY);

  const app = createApp({
    bearerToken: config.API_BEARER_TOKEN,
    corsOrigin: config.CORS_ORIGIN,
    frontendUrl: config.FRONTEND_URL,
    logger: apiLogger,
    dataSource,
    databasePath: config.DATABASE_PATH,
    internalServiceKey: config.INTERNAL_SERVICE_KEY,
    jwtSecret: config.JWT_SECRET,
    encryptionKey: config.ENCRYPTION_KEY,
    githubConfig:
      config.GITHUB_CLIENT_ID && config.GITHUB_CLIENT_SECRET && config.GITHUB_CALLBACK_URL
        ? {
            clientId: config.GITHUB_CLIENT_ID,
            clientSecret: config.GITHUB_CLIENT_SECRET,
            callbackUrl: config.GITHUB_CALLBACK_URL,
            stateSecret: config.JWT_SECRET,
            encryptionKey: config.ENCRYPTION_KEY,
          }
        : undefined,
    telegramBotUsername: process.env.TELEGRAM_BOT_USERNAME,
    openRouterClient,
    openRouterModel: config.OPENROUTER_MODEL,
    openRouterEmbeddingModel: config.OPENROUTER_EMBEDDING_MODEL,
  });

  const port = config.PORT;
  const host = config.HOST;

  try {
    await initializeDatabase();
    apiLogger.info(
      {
        databasePath: config.DATABASE_PATH,
        mode: "SQLite WAL",
      },
      "Database connected successfully",
    );

    const server = app.listen(port, host, () => {
      apiLogger.info(
        {
          host,
          port,
          env: process.env.NODE_ENV || "development",
          logLevel: config.LOG_LEVEL,
        },
        `Video Analyzer API listening at http://${host}:${port}`,
      );
    });

    const shutdown = (signal: string) => {
      apiLogger.info(`Received ${signal}. Gracefully stopping API server...`);
      server.close(async () => {
        sqliteDb.close();
        if (dataSource.isInitialized) {
          await dataSource.destroy();
        }
        if (AppDataSource.isInitialized) {
          await AppDataSource.destroy();
        }
        apiLogger.info("API server stopped cleanly.");
        process.exit(0);
      });
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));
  } catch (error) {
    sqliteDb.close();
    apiLogger.error({ err: error }, "Fatal error starting API server");
    process.exit(1);
  }
};

void main();
