import { getConfig } from "./config.js";
import { createSqliteDataSource } from "./database/appDataSource.js";
import { createReadWriteDb } from "./database/sqlite.js";
import { logger } from "./logger.js";
import { createOpenRouterClient } from "./services/ai/geminiService.js";
import { LinkWorkerDispatcher } from "./services/pipeline/linkPipelineWorker.js";

async function main() {
  const config = getConfig();
  const workerLogger = logger.child({ context: "Worker" });

  workerLogger.info(
    {
      maxConcurrency: config.MAX_CONCURRENT_JOBS,
      tempDir: config.TEMP_DIR,
      databasePath: config.DATABASE_PATH,
      model: config.OPENROUTER_MODEL,
      embeddingModel: config.OPENROUTER_EMBEDDING_MODEL,
    },
    `Starting Video Analyzer Background Worker (Max Concurrency: ${config.MAX_CONCURRENT_JOBS})`,
  );

  try {
    const sqliteDb = createReadWriteDb(config.DATABASE_PATH);

    const dataSource = createSqliteDataSource(config.DATABASE_PATH);
    await dataSource.initialize();
    await dataSource.runMigrations();

    const openRouterClient = createOpenRouterClient(config.OPENROUTER_API_KEY);

    const dispatcher = new LinkWorkerDispatcher(
      dataSource,
      {
        tempDir: config.TEMP_DIR,
        sqliteDb,
        encryptionKey: config.ENCRYPTION_KEY,
        maxVideoDurationSeconds: config.MAX_VIDEO_DURATION_SECONDS,
        maxVideoSizeMb: config.MAX_VIDEO_SIZE_MB,
        openRouterModel: config.OPENROUTER_MODEL,
        openRouterEmbeddingModel: config.OPENROUTER_EMBEDDING_MODEL,
        openRouterClient,
        logger: workerLogger,
      },
      config.MAX_CONCURRENT_JOBS,
    );

    const shutdown = async (signal: string) => {
      workerLogger.info(`Received ${signal}. Gracefully stopping worker...`);
      await dispatcher.stop();
      sqliteDb.close();
      if (dataSource.isInitialized) {
        await dataSource.destroy();
      }
      workerLogger.info("Worker stopped cleanly.");
      process.exit(0);
    };

    process.on("SIGINT", () => void shutdown("SIGINT"));
    process.on("SIGTERM", () => void shutdown("SIGTERM"));

    dispatcher.start();
    workerLogger.info("Background dispatcher running and listening for queued links...");
  } catch (error) {
    workerLogger.error({ err: error }, "Fatal error starting worker");
    process.exit(1);
  }
}

void main();
