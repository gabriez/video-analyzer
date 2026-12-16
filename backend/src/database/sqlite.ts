import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import * as sqliteVec from "sqlite-vec";

export const VIRTUAL_TABLE_STATEMENTS: readonly string[] = [
  `CREATE VIRTUAL TABLE IF NOT EXISTS note_chunks_fts USING fts5(
  section_title,
  chunk_text,
  content='note_chunks',
  content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);`,
  `CREATE TRIGGER IF NOT EXISTS note_chunks_ai AFTER INSERT ON note_chunks BEGIN
  INSERT INTO note_chunks_fts(rowid, section_title, chunk_text)
  VALUES (new.id, new.section_title, new.chunk_text);
END;`,
  `CREATE TRIGGER IF NOT EXISTS note_chunks_ad AFTER DELETE ON note_chunks BEGIN
  INSERT INTO note_chunks_fts(note_chunks_fts, rowid, section_title, chunk_text)
  VALUES ('delete', old.id, old.section_title, old.chunk_text);
END;`,
  `CREATE TRIGGER IF NOT EXISTS note_chunks_au AFTER UPDATE ON note_chunks BEGIN
  INSERT INTO note_chunks_fts(note_chunks_fts, rowid, section_title, chunk_text)
  VALUES ('delete', old.id, old.section_title, old.chunk_text);
  INSERT INTO note_chunks_fts(rowid, section_title, chunk_text)
  VALUES (new.id, new.section_title, new.chunk_text);
END;`,
  `CREATE VIRTUAL TABLE IF NOT EXISTS note_chunks_vec USING vec0(
  chunk_id INTEGER PRIMARY KEY,
  user_id TEXT PARTITION KEY,
  embedding float[768] distance_metric=cosine
);`,
];

export const VIRTUAL_TABLES_SQL = VIRTUAL_TABLE_STATEMENTS.join("\n\n");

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
 * Creates FTS5 and sqlite-vec virtual tables/triggers after TypeORM schema initialization.
 */
export function runSqliteMigrations(db: Database.Database): void {
  db.exec(VIRTUAL_TABLES_SQL);
}
