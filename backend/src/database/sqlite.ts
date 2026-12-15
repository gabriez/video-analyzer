import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";

import { applyInitialSchema } from "./migrations/001_initial_schema.js";

/**
 * Opens a read-write SQLite connection with sqlite-vec loaded and WAL/FK pragmas enabled.
 */
export function createReadWriteDb(dbPath: string): Database.Database {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  sqliteVec.load(db);

  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("busy_timeout = 5000");
  db.pragma("foreign_keys = ON");

  return db;
}

/**
 * Opens a driver-level read-only SQLite connection for RAG queries.
 */
export function createReadOnlyDb(dbPath: string): Database.Database {
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  sqliteVec.load(db);
  db.pragma("busy_timeout = 5000");
  return db;
}

/**
 * Runs all SQLite schema migrations on a read-write database instance.
 */
export function runSqliteMigrations(db: Database.Database): void {
  applyInitialSchema(db);
}
