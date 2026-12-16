import "reflect-metadata";

import { DataSource } from "typeorm";

import { dataSourceOptionsCommon } from "./databaseConfig.js";
import { CoreSchema1797397133574 } from "./migrations/1797397133574-coreSchema.js";

const AppDataSource = new DataSource({
  ...dataSourceOptionsCommon,
  migrations: [CoreSchema1797397133574],
});

/**
 * Creates a TypeORM DataSource for a specific SQLite path (or `:memory:`).
 */
export function createSqliteDataSource(databasePath: string): DataSource {
  return new DataSource({
    ...dataSourceOptionsCommon,
    type: "sqlite",
    database: databasePath,
    migrations: [CoreSchema1797397133574],
  });
}

/**
 * Inicializa la base de datos y configura los pragmas de SQLite para WAL mode.
 */
export async function initializeDatabase(): Promise<DataSource> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
    await AppDataSource.query("PRAGMA journal_mode = WAL;");
    await AppDataSource.query("PRAGMA busy_timeout = 5000;");
    await AppDataSource.query("PRAGMA synchronous = NORMAL;");
  }
  return AppDataSource;
}

export default AppDataSource;
