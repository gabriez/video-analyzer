import type { SqliteConnectionOptions } from "typeorm/driver/sqlite/SqliteConnectionOptions.js";
import { AnalyzedLinkEntity } from "./entities/AnalyzedLinkEntity.js";
import { NoteChunkEntity } from "./entities/NoteChunkEntity.js";
import { OAuthConnectionEntity } from "./entities/OAuthConnectionEntity.js";
import { ResumeEntity } from "./entities/ResumeEntity.js";
import { TelegramLinkTokenEntity } from "./entities/TelegramLinkTokenEntity.js";
import { UserEntity } from "./entities/UserEntity.js";

export const DB_DATABASE = process.env.DB_DATABASE ?? "database.sqlite";

const databaseConfig: SqliteConnectionOptions = {
  database: DB_DATABASE,
  logging: process.env.DB_LOGGING === "true",
  synchronize: process.env.DB_SYNCHRONIZE === "true",
  type: "sqlite",
};

export const dataSourceOptionsCommon: SqliteConnectionOptions = {
  ...databaseConfig,
  entities: [ResumeEntity, UserEntity, OAuthConnectionEntity, TelegramLinkTokenEntity, AnalyzedLinkEntity, NoteChunkEntity],
};
