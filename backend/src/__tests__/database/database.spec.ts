import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createSqliteDataSource } from "#database/appDataSource.js";
import { ResumeEntity } from "#database/entities/ResumeEntity.js";
import { ResumeStatus } from "../../types/resume.js";

describe("Database Configuration & ResumeEntity Lifecycle (SQLite)", () => {
  let tempDir: string;
  let dataSource: DataSource;

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "db-lifecycle-test-"));
    dataSource = createSqliteDataSource(path.join(tempDir, "test.sqlite"));
    await dataSource.initialize();
    await dataSource.query("PRAGMA journal_mode = WAL;");
    await dataSource.query("PRAGMA busy_timeout = 5000;");
    await dataSource.query("PRAGMA synchronous = NORMAL;");
    await dataSource.synchronize();
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    const repository = dataSource.getRepository(ResumeEntity);
    await repository.clear();
  });

  it("should initialize the SQLite data source successfully", () => {
    expect(dataSource.isInitialized).toBe(true);
    expect(dataSource.options.type).toBe("better-sqlite3");
  });

  it("should create note_chunks_fts and note_chunks_vec via TypeORM migrations", async () => {
    const migDir = fs.mkdtempSync(path.join(os.tmpdir(), "db-migrations-test-"));
    const migDs = createSqliteDataSource(path.join(migDir, "migrated.db"));
    try {
      await migDs.initialize();
      await migDs.runMigrations();
      const tables = (await migDs.query(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('note_chunks_fts', 'note_chunks_vec')",
      )) as Array<{ name: string }>;
      expect(tables.map((t) => t.name).sort()).toEqual(["note_chunks_fts", "note_chunks_vec"]);
    } finally {
      if (migDs.isInitialized) {
        await migDs.destroy();
      }
      fs.rmSync(migDir, { recursive: true, force: true });
    }
  });

  it("should confirm WAL mode pragma is active on SQLite", async () => {
    const result = (await dataSource.query("PRAGMA journal_mode;")) as Array<{
      journal_mode: string;
    }>;

    expect(result).toBeDefined();
    expect(result[0]?.journal_mode.toLowerCase()).toBe("wal");
  });

  it("should insert a new ResumeEntity in in_progress state with required fields", async () => {
    const repository = dataSource.getRepository(ResumeEntity);

    const newJob = repository.create({
      telegramId: "tg-user-12345",
      videoUrl: "https://example.com/sample-video.mp4",
      status: ResumeStatus.InProgress,
    });

    const savedJob = await repository.save(newJob);

    expect(savedJob.id).toBeDefined();
    expect(savedJob.telegramId).toBe("tg-user-12345");
    expect(savedJob.videoUrl).toBe("https://example.com/sample-video.mp4");
    expect(savedJob.status).toBe(ResumeStatus.InProgress);
    expect(savedJob.hasAudio).toBe(false);
    expect(savedJob.transcription).toBeNull();
    expect(savedJob.content).toBeNull();
    expect(savedJob.errorMessage).toBeNull();
    expect(savedJob.deliveryAttempts).toBe(0);
    expect(savedJob.nextDeliveryRetryAt).toBeNull();
    expect(savedJob.deliveredAt).toBeNull();
    expect(savedJob.create_at).toBeInstanceOf(Date);
    expect(savedJob.updated_at).toBeInstanceOf(Date);
  });

  it("should transition entity status from in_progress to processed, then sent", async () => {
    const repository = dataSource.getRepository(ResumeEntity);

    const job = await repository.save(
      repository.create({
        telegramId: "tg-transition-test",
        videoUrl: "https://example.com/transition.mp4",
        status: ResumeStatus.InProgress,
      }),
    );

    expect(job.status).toBe(ResumeStatus.InProgress);

    // Transition to processed
    job.status = ResumeStatus.Processed;
    job.hasAudio = true;
    job.transcription = "Full transcribed text here";
    job.content = "Multi-modal summarized bullets";
    const processedJob = await repository.save(job);

    expect(processedJob.status).toBe(ResumeStatus.Processed);
    expect(processedJob.hasAudio).toBe(true);
    expect(processedJob.transcription).toBe("Full transcribed text here");
    expect(processedJob.content).toBe("Multi-modal summarized bullets");

    // Transition to sent
    processedJob.status = ResumeStatus.Sent;
    processedJob.deliveredAt = new Date();
    const sentJob = await repository.save(processedJob);

    expect(sentJob.status).toBe(ResumeStatus.Sent);
    expect(sentJob.deliveredAt).toBeInstanceOf(Date);
  });

  it("should transition entity status to failed and record errorMessage", async () => {
    const repository = dataSource.getRepository(ResumeEntity);

    const job = await repository.save(
      repository.create({
        telegramId: "tg-fail-test",
        videoUrl: "https://example.com/failed.mp4",
        status: ResumeStatus.InProgress,
      }),
    );

    job.status = ResumeStatus.Failed;
    job.errorMessage = "yt-dlp: video unavailable or private";
    const failedJob = await repository.save(job);

    expect(failedJob.status).toBe(ResumeStatus.Failed);
    expect(failedJob.errorMessage).toBe("yt-dlp: video unavailable or private");
  });

  it("should query pending jobs ordered by create_at ASC", async () => {
    const repository = dataSource.getRepository(ResumeEntity);

    // Insert 3 jobs with sequential timestamps
    const job1 = repository.create({
      telegramId: "user-1",
      videoUrl: "https://example.com/video1.mp4",
      status: ResumeStatus.InProgress,
      create_at: new Date(Date.now() - 3000),
    });
    const job2 = repository.create({
      telegramId: "user-2",
      videoUrl: "https://example.com/video2.mp4",
      status: ResumeStatus.InProgress,
      create_at: new Date(Date.now() - 2000),
    });
    const job3 = repository.create({
      telegramId: "user-3",
      videoUrl: "https://example.com/video3.mp4",
      status: ResumeStatus.InProgress,
      create_at: new Date(Date.now() - 1000),
    });

    await repository.save([job2, job3, job1]); // intentionally saved out of order

    const pendingJobs = await repository.find({
      where: { status: ResumeStatus.InProgress },
      order: { create_at: "ASC" },
    });

    expect(pendingJobs.length).toBe(3);
    expect(pendingJobs[0]?.telegramId).toBe("user-1");
    expect(pendingJobs[1]?.telegramId).toBe("user-2");
    expect(pendingJobs[2]?.telegramId).toBe("user-3");
  });

  it("should claim next pending job with properly mapped camelCase videoUrl and telegramId", async () => {
    const { ResumeDatabaseService } = await import("#services/database/resumeDatabaseService.js");
    const service = new ResumeDatabaseService(dataSource);

    await service.createAndSave({
      telegramId: "tg-claim-test-123",
      videoUrl: "https://www.youtube.com/watch?v=J1-44DvwG68",
    });

    const claimed = await service.claimNextPending();

    expect(claimed).not.toBeNull();
    expect(claimed?.telegramId).toBe("tg-claim-test-123");
    expect(claimed?.videoUrl).toBe("https://www.youtube.com/watch?v=J1-44DvwG68");
    expect(claimed?.status).toBe(ResumeStatus.InProgress);
    expect(claimed?.id).toBeDefined();
  });
});

describe("Unified SQLite Schema, WAL, FTS5 & sqlite-vec", () => {
  it("should enable WAL mode, foreign keys, FTS5 triggers, vec0 partition KNN, and read-only enforcement", async () => {
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const { createSqliteDataSource } = await import("#database/appDataSource.js");
    const { createReadOnlyDb, createReadWriteDb, runSqliteMigrations } = await import("#database/sqlite.js");

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "va-sqlite-test-"));
    const dbPath = path.join(tmpDir, "app.db");

    const ds = createSqliteDataSource(dbPath);
    ds.setOptions({ synchronize: true });
    await ds.initialize();
    await ds.destroy();

    const rwDb = createReadWriteDb(dbPath);
    try {
      runSqliteMigrations(rwDb);

      // 1. Verify WAL mode and foreign_keys
      const journalMode = rwDb.pragma("journal_mode", { simple: true }) as string;
      const foreignKeys = rwDb.pragma("foreign_keys", { simple: true }) as number;
      expect(journalMode.toLowerCase()).toBe("wal");
      expect(foreignKeys).toBe(1);

      // 2. Seed two users and analyzed_links (verifies FK enforcement too)
      rwDb.prepare("INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)").run("user-a", "a@example.com", "hash-a");
      rwDb.prepare("INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)").run("user-b", "b@example.com", "hash-b");

      expect(() =>
        rwDb
          .prepare("INSERT INTO analyzed_links (id, user_id, platform, canonical_url, status) VALUES (?, ?, ?, ?, ?)")
          .run("link-bad", "non-existent", "youtube", "https://youtube.com/watch?v=bad", "queued"),
      ).toThrow();

      rwDb
        .prepare("INSERT INTO analyzed_links (id, user_id, platform, canonical_url, status) VALUES (?, ?, ?, ?, ?)")
        .run("link-a", "user-a", "youtube", "https://youtube.com/watch?v=aaa", "completed");
      rwDb
        .prepare("INSERT INTO analyzed_links (id, user_id, platform, canonical_url, status) VALUES (?, ?, ?, ?, ?)")
        .run("link-b", "user-b", "youtube", "https://youtube.com/watch?v=bbb", "completed");

      // 3. FTS5 insert & delete sync triggers
      const insertChunk = rwDb.prepare("INSERT INTO note_chunks (link_id, user_id, section_title, chunk_text) VALUES (?, ?, ?, ?)");
      const chunkA1 = Number(insertChunk.run("link-a", "user-a", "Key Concepts", "TypeScript hexagonal architecture guide").lastInsertRowid);
      const chunkA2 = Number(insertChunk.run("link-a", "user-a", "Tips", "Temporary deleted note about cooking").lastInsertRowid);
      const chunkB1 = Number(insertChunk.run("link-b", "user-b", "Architecture", "TypeScript microservices for user B").lastInsertRowid);

      const ftsBeforeDelete = rwDb.prepare("SELECT rowid FROM note_chunks_fts WHERE note_chunks_fts MATCH ?").all("cooking") as Array<{
        rowid: number;
      }>;
      expect(ftsBeforeDelete.map((r) => r.rowid)).toEqual([chunkA2]);

      rwDb.prepare("DELETE FROM note_chunks WHERE id = ?").run(chunkA2);
      const ftsAfterDelete = rwDb.prepare("SELECT rowid FROM note_chunks_fts WHERE note_chunks_fts MATCH ?").all("cooking") as Array<{
        rowid: number;
      }>;
      expect(ftsAfterDelete).toHaveLength(0);

      // 4. vec0 inserts & cosine KNN query strictly partitioned by user_id
      const makeVec = (primaryIdx: number): Float32Array => {
        const arr = new Float32Array(768);
        arr[primaryIdx] = 1.0;
        return arr;
      };

      const insertVec = rwDb.prepare("INSERT INTO note_chunks_vec (chunk_id, user_id, embedding) VALUES (?, ?, ?)");
      insertVec.run(BigInt(chunkA1), "user-a", makeVec(0));
      insertVec.run(BigInt(chunkB1), "user-b", makeVec(0));

      const roDb = createReadOnlyDb(dbPath);
      try {
        const knnResults = roDb
          .prepare(
            `SELECT chunk_id, distance
             FROM note_chunks_vec
             WHERE embedding MATCH ? AND k = 5 AND user_id = ?`,
          )
          .all(makeVec(0), "user-a") as Array<{ chunk_id: number; distance: number }>;

        expect(knnResults).toHaveLength(1);
        expect(knnResults[0]?.chunk_id).toBe(chunkA1);
        expect(knnResults[0]?.distance).toBeCloseTo(0, 5);

        // 5. Read-only connection rejects mutations at driver level
        expect(() => roDb.prepare("INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)").run("u3", "c@example.com", "h")).toThrow();
        expect(() => roDb.prepare("UPDATE users SET email = ? WHERE id = ?").run("x@example.com", "user-a")).toThrow();
        expect(() => roDb.prepare("DELETE FROM users WHERE id = ?").run("user-a")).toThrow();
      } finally {
        roDb.close();
      }
    } finally {
      rwDb.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
