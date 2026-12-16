import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSqliteDataSource } from "../../../database/appDataSource.js";
import { createReadWriteDb, runSqliteMigrations } from "../../../database/sqlite.js";
import { queryUserNotesReadOnly, sanitizeFts5Query, UnlinkedTelegramUserError } from "../../../services/rag/ragService.js";

describe("Read-Only Hybrid RAG Service (vec0 + FTS5 + RRF)", () => {
  let tmpDir: string;
  let dbPath: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "va-rag-test-"));
    dbPath = path.join(tmpDir, "app.db");

    const ds = createSqliteDataSource(dbPath);
    ds.setOptions({ synchronize: true });
    await ds.initialize();
    await ds.destroy();

    const rwDb = createReadWriteDb(dbPath);
    try {
      runSqliteMigrations(rwDb);

      rwDb.prepare("INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)").run("user-a", "a@example.com", "pw");
      rwDb.prepare("INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)").run("user-b", "b@example.com", "pw");

      rwDb.prepare("INSERT INTO oauth_connections (id, user_id, provider, external_id) VALUES (?, ?, 'telegram', ?)").run("tg-a", "user-a", "1001");
      rwDb.prepare("INSERT INTO oauth_connections (id, user_id, provider, external_id) VALUES (?, ?, 'telegram', ?)").run("tg-b", "user-b", "2002");

      rwDb
        .prepare("INSERT INTO analyzed_links (id, user_id, platform, canonical_url, title, status) VALUES (?, ?, ?, ?, ?, ?)")
        .run("link-a", "user-a", "youtube", "https://www.youtube.com/watch?v=aaa", "SQLite WAL Mastery", "completed");
      rwDb
        .prepare("INSERT INTO analyzed_links (id, user_id, platform, canonical_url, title, status) VALUES (?, ?, ?, ?, ?, ?)")
        .run("link-b", "user-b", "youtube", "https://www.youtube.com/watch?v=bbb", "Secret User B Note", "completed");

      const insertChunk = rwDb.prepare("INSERT INTO note_chunks (link_id, user_id, section_title, chunk_text) VALUES (?, ?, ?, ?)");
      const insertVec = rwDb.prepare("INSERT INTO note_chunks_vec (chunk_id, user_id, embedding) VALUES (?, ?, ?)");

      const vecMatch = new Float32Array(768);
      vecMatch[0] = 1.0;

      const vecOther = new Float32Array(768);
      vecOther[1] = 1.0;

      const cA1 = Number(insertChunk.run("link-a", "user-a", "Sinopsis", "SQLite WAL mode improves concurrent read throughput.").lastInsertRowid);
      const cA2 = Number(insertChunk.run("link-a", "user-a", "Puntos Clave", "Always set busy_timeout to 5000ms.").lastInsertRowid);
      const cB1 = Number(insertChunk.run("link-b", "user-b", "Secret", "User B confidential SQLite WAL secret.").lastInsertRowid);

      insertVec.run(BigInt(cA1), "user-a", vecMatch);
      insertVec.run(BigInt(cA2), "user-a", vecOther);
      insertVec.run(BigInt(cB1), "user-b", vecMatch);
    } finally {
      rwDb.close();
    }
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("should sanitize FTS5 queries safely against syntax operators", () => {
    expect(sanitizeFts5Query('SQLite "WAL" OR NOT (test)*')).toBe('"SQLite" OR "WAL" OR "OR" OR "NOT" OR "test"');
    expect(sanitizeFts5Query("??? !!!")).toBe("");
  });

  it("should enforce strict user_id isolation and synthesize answer from <context_notes>", async () => {
    const queryVec = new Array(768).fill(0);
    queryVec[0] = 1.0;

    const createCompletionMock = vi.fn().mockResolvedValue({
      choices: [{ message: { content: "SQLite WAL mode improves concurrent reads." } }],
    });

    const result = await queryUserNotesReadOnly(dbPath, {
      telegramChatId: "1001",
      question: "How does SQLite WAL help?",
      openRouterClient: {
        embeddings: {
          create: vi.fn().mockResolvedValue({ data: [{ embedding: queryVec }] }),
        },
        chat: {
          completions: { create: createCompletionMock },
        },
      },
    });

    expect(result.answer).toBe("SQLite WAL mode improves concurrent reads.");
    expect(result.sources.length).toBeGreaterThan(0);
    expect(result.sources.every((s) => s.link_id === "link-a")).toBe(true);
    expect(JSON.stringify(result.sources)).not.toContain("User B confidential");

    const firstCall = createCompletionMock.mock.calls[0]?.[0] as { messages?: Array<{ content: string }> } | undefined;
    const promptContent = firstCall?.messages?.[1]?.content ?? "";
    expect(promptContent).toContain("<context_notes>");
    expect(promptContent).not.toContain("User B confidential");
  });

  it("should reject unlinked Telegram chat IDs", async () => {
    await expect(
      queryUserNotesReadOnly(dbPath, {
        telegramChatId: "999999",
        question: "Anything?",
        openRouterClient: {
          embeddings: { create: vi.fn() },
          chat: { completions: { create: vi.fn() } },
        },
      }),
    ).rejects.toThrowError(UnlinkedTelegramUserError);
  });
});
