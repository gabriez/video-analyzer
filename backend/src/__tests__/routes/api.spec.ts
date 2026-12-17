import type { Server } from "node:http";
import type { DataSource } from "typeorm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../../app.js";
import { createSqliteDataSource } from "../../database/appDataSource.js";
import { ResumeDatabaseService } from "../../services/database/resumeDatabaseService.js";
import { ResumeStatus } from "../../types/resume.js";

describe("HTTP API Endpoints - POST /api/v1/analyze", () => {
  const TEST_BEARER_TOKEN = "api-secret-token-lan-999";
  let server: Server | undefined;
  let baseUrl: string;
  let dataSource: DataSource;
  let databaseService: ResumeDatabaseService;

  beforeAll(async () => {
    process.env.API_BEARER_TOKEN = TEST_BEARER_TOKEN;
    process.env.OPENROUTER_API_KEY = "test-openrouter-key";

    dataSource = createSqliteDataSource(":memory:");
    await dataSource.initialize();
    await dataSource.synchronize();

    databaseService = new ResumeDatabaseService(dataSource);
    const app = createApp({
      bearerToken: TEST_BEARER_TOKEN,
      databaseService,
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const address = server?.address();
        if (address && typeof address === "object") {
          baseUrl = `http://127.0.0.1:${address.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => {
        server?.close(() => resolve());
      });
    }
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
  });

  beforeEach(async () => {
    await databaseService.clear();
  });

  it("should return 202 Accepted and create database record when payload and Bearer token are valid", async () => {
    const payload = {
      telegramId: "tg-user-777",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    };

    const response = await fetch(`${baseUrl}/api/v1/analyze`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${TEST_BEARER_TOKEN}`,
      },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(202);

    const body = (await response.json()) as {
      jobId: string;
      status: string;
      message: string;
    };

    expect(body.status).toBe(ResumeStatus.Created);
    expect(body.message).toBe("Video queued for analysis");
    expect(body.jobId).toBeDefined();

    // Verify record in SQLite database via injected service
    const savedEntity = await databaseService.findById(Number(body.jobId));

    expect(savedEntity).toBeDefined();
    expect(savedEntity?.telegramId).toBe("tg-user-777");
    expect(savedEntity?.videoUrl).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(savedEntity?.originalPrompt).toBeNull();
    expect(savedEntity?.analysisPrompt).toBeNull();
    expect(savedEntity?.storagePrompt).toBeNull();
    expect(savedEntity?.status).toBe(ResumeStatus.Created);
  });

  it("should persist originalPrompt, analysisPrompt and storagePrompt when provided", async () => {
    const payload = {
      telegramId: "tg-user-888",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      originalPrompt: "Guarda este video y dame los pasos en categoria tejer",
      analysisPrompt: "dame los pasos mencionados alli",
      storagePrompt: "guardalos en una categoria llamada tejer",
    };

    const response = await fetch(`${baseUrl}/api/v1/analyze`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${TEST_BEARER_TOKEN}`,
      },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(202);

    const body = (await response.json()) as {
      jobId: string;
      status: string;
      message: string;
    };

    const savedEntity = await databaseService.findById(Number(body.jobId));
    expect(savedEntity).toBeDefined();
    expect(savedEntity?.telegramId).toBe("tg-user-888");
    expect(savedEntity?.originalPrompt).toBe("Guarda este video y dame los pasos en categoria tejer");
    expect(savedEntity?.analysisPrompt).toBe("dame los pasos mencionados alli");
    expect(savedEntity?.storagePrompt).toBe("guardalos en una categoria llamada tejer");
  });

  it("should return 400 Bad Request with structured errors when url is missing or not a valid URL", async () => {
    const payload = {
      telegramId: "tg-user-777",
      url: "not-a-valid-http-url",
    };

    const response = await fetch(`${baseUrl}/api/v1/analyze`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${TEST_BEARER_TOKEN}`,
      },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(400);

    const body = (await response.json()) as { error: string; details?: Record<string, string[]> };
    expect(body.error).toBe("Validation error");
    expect(body.details).toBeDefined();
    expect(body.details?.url).toBeDefined();
    expect(Array.isArray(body.details?.url)).toBe(true);
    expect(body.details?.url?.[0]).toContain("valid video URL");
  });

  it("should return 400 Bad Request when telegramId is missing or empty", async () => {
    const payload = {
      telegramId: "",
      url: "https://example.com/video.mp4",
    };

    const response = await fetch(`${baseUrl}/api/v1/analyze`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${TEST_BEARER_TOKEN}`,
      },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(400);

    const body = (await response.json()) as { error: string; details?: Record<string, string[]> };
    expect(body.error).toBe("Validation error");
    expect(body.details?.telegramId).toBeDefined();
    expect(body.details?.telegramId?.[0]).toBe("telegramId is required");
  });

  it("should return 401 Unauthorized when Bearer token is omitted or invalid", async () => {
    const payload = {
      telegramId: "tg-user-777",
      url: "https://example.com/video.mp4",
    };

    // Missing header
    const resNoAuth = await fetch(`${baseUrl}/api/v1/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(resNoAuth.status).toBe(401);

    // Invalid token
    const resBadToken = await fetch(`${baseUrl}/api/v1/analyze`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer wrong-token-xyz",
      },
      body: JSON.stringify(payload),
    });
    expect(resBadToken.status).toBe(401);
  });
});

describe("Internal n8n API, Auth & Portal Dashboard Endpoints", () => {
  const INTERNAL_KEY = "internal-n8n-secret-123";
  const JWT_SECRET = "portal-jwt-secret-123";
  let tmpDir: string;
  let dbPath: string;
  let sqliteDb: import("better-sqlite3").Database;
  let dataSource: import("typeorm").DataSource;
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const { vi } = await import("vitest");
    const { createSqliteDataSource } = await import("../../database/appDataSource.js");
    const { createReadWriteDb, runSqliteMigrations } = await import("../../database/sqlite.js");

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "va-api-sqlite-"));
    dbPath = path.join(tmpDir, "app.db");
    dataSource = createSqliteDataSource(dbPath);
    dataSource.setOptions({ synchronize: true });
    await dataSource.initialize();
    sqliteDb = createReadWriteDb(dbPath);
    runSqliteMigrations(sqliteDb);

    const mockVec = new Array(768).fill(0);
    mockVec[0] = 1.0;

    const app = createApp({
      bearerToken: "legacy-unused",
      dataSource,
      databasePath: dbPath,
      internalServiceKey: INTERNAL_KEY,
      jwtSecret: JWT_SECRET,
      openRouterClient: {
        embeddings: { create: vi.fn().mockResolvedValue({ data: [{ embedding: mockVec }] }) },
        chat: {
          completions: {
            create: vi.fn().mockResolvedValue({ choices: [{ message: { content: "Synthesized answer from notes." } }] }),
          },
        },
      },
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const address = server.address();
        if (address && typeof address === "object") {
          baseUrl = `http://127.0.0.1:${address.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    const fs = await import("node:fs");
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    await dataSource.destroy();
    sqliteDb.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("should register/login user, verify Telegram OTP, ingest/retry links, query notes, and list dashboard links", async () => {
    const { generateTelegramLinkToken } = await import("../../services/linking/telegramLink.js");

    // 1. Register user
    const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "alice@example.com", password: "password123" }),
    });
    expect(regRes.status).toBe(201);
    const regData = (await regRes.json()) as { token: string; user: { id: string } };
    expect(regData.token).toBeTruthy();

    // 2. Login user
    const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "alice@example.com", password: "password123" }),
    });
    expect(loginRes.status).toBe(200);

    // 3. Reject internal endpoint without X-Internal-Service-Key
    const unauthIngest = await fetch(`${baseUrl}/api/v1/links/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ telegram_chat_id: "777", raw_url: "https://youtu.be/abc" }),
    });
    expect(unauthIngest.status).toBe(401);

    // 4. Verify Telegram OTP token via internal endpoint
    const { token: otpToken } = await generateTelegramLinkToken(dataSource, regData.user.id, "TestBot");
    const verifyRes = await fetch(`${baseUrl}/api/v1/auth/telegram/verify`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Service-Key": INTERNAL_KEY,
      },
      body: JSON.stringify({ token: otpToken, telegram_chat_id: "777888" }),
    });
    expect(verifyRes.status).toBe(200);
    const verifyJson = (await verifyRes.json()) as { ok: boolean; user_id: string };
    expect(verifyJson.ok).toBe(true);
    expect(verifyJson.user_id).toBe(regData.user.id);

    // 5. Ingest a new link (202 Accepted)
    const ingestRes = await fetch(`${baseUrl}/api/v1/links/ingest`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Service-Key": INTERNAL_KEY,
      },
      body: JSON.stringify({
        telegram_chat_id: "777888",
        raw_url: "https://youtu.be/dQw4w9WgXcQ?si=tracking",
        user_query: "Summarize key takeaways",
      }),
    });
    expect(ingestRes.status).toBe(202);
    const ingestJson = (await ingestRes.json()) as { link_id: string; status: string };
    expect(ingestJson.status).toBe("queued");

    // 6. Duplicate queued link returns 200 without re-queuing
    const dupRes = await fetch(`${baseUrl}/api/v1/links/ingest`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Service-Key": INTERNAL_KEY,
      },
      body: JSON.stringify({
        telegram_chat_id: "777888",
        raw_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      }),
    });
    expect(dupRes.status).toBe(200);

    // 7. Failed link allows re-queue (202 Accepted)
    sqliteDb.prepare("UPDATE analyzed_links SET status = 'failed', error_message = 'network error' WHERE id = ?").run(ingestJson.link_id);
    const retryRes = await fetch(`${baseUrl}/api/v1/links/ingest`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Service-Key": INTERNAL_KEY,
      },
      body: JSON.stringify({
        telegram_chat_id: "777888",
        raw_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      }),
    });
    expect(retryRes.status).toBe(202);
    const retryJson = (await retryRes.json()) as { retried: boolean; status: string };
    expect(retryJson.retried).toBe(true);
    expect(retryJson.status).toBe("queued");

    // 8. Dashboard endpoints (GET /api/links & GET /api/links/:id)
    const listUnauth = await fetch(`${baseUrl}/api/v1/links`);
    expect(listUnauth.status).toBe(401);

    const listRes = await fetch(`${baseUrl}/api/v1/links?platform=youtube`, {
      headers: { Authorization: `Bearer ${regData.token}` },
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { items: Array<{ id: string }>; pagination: { total: number } };
    expect(listJson.items).toHaveLength(1);
    expect(listJson.pagination.total).toBe(1);

    const detailRes = await fetch(`${baseUrl}/api/v1/links/${ingestJson.link_id}`, {
      headers: { Authorization: `Bearer ${regData.token}` },
    });
    expect(detailRes.status).toBe(200);

    // 9. Query notes endpoint (read-only RAG)
    const queryRes = await fetch(`${baseUrl}/api/v1/notes/query`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Service-Key": INTERNAL_KEY,
      },
      body: JSON.stringify({ telegram_chat_id: "777888", question: "What did I save?" }),
    });
    expect(queryRes.status).toBe(200);

    // 9b. User-authenticated RAG query endpoint (POST /api/v1/links/query)
    const userQueryUnauth = await fetch(`${baseUrl}/api/v1/links/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "What did I save?" }),
    });
    expect(userQueryUnauth.status).toBe(401);

    const userQueryBad = await fetch(`${baseUrl}/api/v1/links/query`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${regData.token}`,
      },
      body: JSON.stringify({ question: "   " }),
    });
    expect(userQueryBad.status).toBe(400);

    const userQueryOk = await fetch(`${baseUrl}/api/v1/links/query`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${regData.token}`,
      },
      body: JSON.stringify({ question: "What did I save?" }),
    });
    expect(userQueryOk.status).toBe(200);
    const userQueryJson = (await userQueryOk.json()) as { answer: string; sources: unknown[] };
    expect(typeof userQueryJson.answer).toBe("string");
    expect(Array.isArray(userQueryJson.sources)).toBe(true);

    // 10. Retry failed link endpoint (POST /api/v1/links/:id/retry)
    const retryUnauth = await fetch(`${baseUrl}/api/v1/links/${ingestJson.link_id}/retry`, { method: "POST" });
    expect(retryUnauth.status).toBe(401);

    const retryMissing = await fetch(`${baseUrl}/api/v1/links/nonexistent-id/retry`, {
      method: "POST",
      headers: { Authorization: `Bearer ${regData.token}` },
    });
    expect(retryMissing.status).toBe(404);

    // Currently `completed` -> 409 Conflict
    const retryNonFailed = await fetch(`${baseUrl}/api/v1/links/${ingestJson.link_id}/retry`, {
      method: "POST",
      headers: { Authorization: `Bearer ${regData.token}` },
    });
    expect(retryNonFailed.status).toBe(409);

    // Mark as `failed` -> 202 Accepted and resets to `queued`
    sqliteDb.prepare("UPDATE analyzed_links SET status = 'failed', error_message = 'boom' WHERE id = ?").run(ingestJson.link_id);
    const retryOk = await fetch(`${baseUrl}/api/v1/links/${ingestJson.link_id}/retry`, {
      method: "POST",
      headers: { Authorization: `Bearer ${regData.token}` },
    });
    expect(retryOk.status).toBe(202);
    const retryEndpointJson = (await retryOk.json()) as { status: string; retried: boolean };
    expect(retryEndpointJson).toMatchObject({ status: "queued", retried: true });

    const updatedRow = sqliteDb.prepare("SELECT status, error_message FROM analyzed_links WHERE id = ?").get(ingestJson.link_id) as {
      status: string;
      error_message: string | null;
    };
    expect(updatedRow).toEqual({ status: "queued", error_message: null });
  });
});
