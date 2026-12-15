import type Database from "better-sqlite3";

export const INITIAL_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS oauth_connections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('github', 'mega', 'telegram')),
  external_id TEXT,
  encrypted_credentials TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, provider),
  UNIQUE(provider, external_id)
);

CREATE TABLE IF NOT EXISTS telegram_link_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS analyzed_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  canonical_url TEXT NOT NULL,
  user_query TEXT,
  creator TEXT,
  title TEXT,
  category TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  summary_tldr TEXT,
  github_path TEXT,
  github_commit_sha TEXT,
  mega_file_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, canonical_url)
);

CREATE INDEX IF NOT EXISTS idx_analyzed_links_user_status ON analyzed_links(user_id, status);
CREATE INDEX IF NOT EXISTS idx_analyzed_links_status_created ON analyzed_links(status, created_at);

CREATE TABLE IF NOT EXISTS note_chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id TEXT NOT NULL REFERENCES analyzed_links(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  section_title TEXT NOT NULL,
  chunk_text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_note_chunks_link_id ON note_chunks(link_id);
CREATE INDEX IF NOT EXISTS idx_note_chunks_user_id ON note_chunks(user_id);

CREATE VIRTUAL TABLE IF NOT EXISTS note_chunks_fts USING fts5(
  section_title,
  chunk_text,
  content='note_chunks',
  content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS note_chunks_ai AFTER INSERT ON note_chunks BEGIN
  INSERT INTO note_chunks_fts(rowid, section_title, chunk_text)
  VALUES (new.id, new.section_title, new.chunk_text);
END;

CREATE TRIGGER IF NOT EXISTS note_chunks_ad AFTER DELETE ON note_chunks BEGIN
  INSERT INTO note_chunks_fts(note_chunks_fts, rowid, section_title, chunk_text)
  VALUES ('delete', old.id, old.section_title, old.chunk_text);
END;

CREATE TRIGGER IF NOT EXISTS note_chunks_au AFTER UPDATE ON note_chunks BEGIN
  INSERT INTO note_chunks_fts(note_chunks_fts, rowid, section_title, chunk_text)
  VALUES ('delete', old.id, old.section_title, old.chunk_text);
  INSERT INTO note_chunks_fts(rowid, section_title, chunk_text)
  VALUES (new.id, new.section_title, new.chunk_text);
END;

CREATE VIRTUAL TABLE IF NOT EXISTS note_chunks_vec USING vec0(
  chunk_id INTEGER PRIMARY KEY,
  user_id TEXT PARTITION KEY,
  embedding float[768] distance_metric=cosine
);
`;

export function applyInitialSchema(db: Database.Database): void {
  db.exec(INITIAL_SCHEMA_SQL);
}
