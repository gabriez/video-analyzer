import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";
import type { BetterSqlite3ConnectionOptions } from "typeorm/driver/better-sqlite3/BetterSqlite3ConnectionOptions.js";
import { AnalyzedLinkEntity } from "./entities/AnalyzedLinkEntity.js";
import { NoteChunkEntity } from "./entities/NoteChunkEntity.js";
import { OAuthConnectionEntity } from "./entities/OAuthConnectionEntity.js";
import { ResumeEntity } from "./entities/ResumeEntity.js";
import { TelegramLinkTokenEntity } from "./entities/TelegramLinkTokenEntity.js";
import { UserEntity } from "./entities/UserEntity.js";

export const DB_DATABASE = process.env.DATABASE_PATH ?? process.env.DB_DATABASE ?? "./data/app.db";

export function prepareBetterSqlite3Database(db: Database.Database): void {
  sqliteVec.load(db);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("busy_timeout = 5000");
  db.pragma("foreign_keys = ON");
}

if (DB_DATABASE !== ":memory:") {
  fs.mkdirSync(path.dirname(DB_DATABASE), { recursive: true });
}

const databaseConfig: BetterSqlite3ConnectionOptions = {
  database: DB_DATABASE,
  enableWAL: true,
  logging: process.env.DB_LOGGING === "true",
  prepareDatabase: prepareBetterSqlite3Database,
  synchronize: process.env.DB_SYNCHRONIZE === "true",
  type: "better-sqlite3",
};

export const dataSourceOptionsCommon: BetterSqlite3ConnectionOptions = {
  ...databaseConfig,
  entities: [ResumeEntity, UserEntity, OAuthConnectionEntity, TelegramLinkTokenEntity, AnalyzedLinkEntity, NoteChunkEntity],
};
