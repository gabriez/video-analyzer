import "reflect-metadata";

import type { Server } from "node:http";
import express from "express";
import type { DataSource } from "typeorm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../../app.js";
import { DEFAULT_EXTENSION_TOKEN_TTL_SECONDS } from "../../controllers/authController.js";
import { createSqliteDataSource } from "../../database/appDataSource.js";
import { UserEntity } from "../../database/entities/UserEntity.js";
import { signUserToken, verifyUserToken } from "../../middleware/auth.js";
import { createUserAuthRouter } from "../../routes/authRoutes.js";
import { createLinksRouter } from "../../routes/linksRoutes.js";

const JWT_SECRET = "test-jwt-secret-phase-1";

async function startServer(app: express.Express): Promise<{ server: Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address !== "object") {
        throw new Error("Expected TCP server address");
      }
      resolve({ server, baseUrl: `http://127.0.0.1:${address.port}` });
    });
  });
}

async function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe("POST /api/v1/links/ingest-batch", () => {
  let dataSource: DataSource;
  let server: Server;
  let baseUrl: string;
  let token: string;
  let nowMs: number;

  beforeEach(async () => {
    nowMs = 1_700_000_000_000;
    dataSource = createSqliteDataSource(":memory:");
    dataSource.setOptions({ synchronize: true });
    await dataSource.initialize();

    await dataSource.getRepository(UserEntity).save({
      id: "user-1",
      email: "user1@example.com",
      passwordHash: "hash",
    });
    token = signUserToken("user-1", JWT_SECRET);

    const app = express();
    app.use(express.json());
    app.use("/api/v1/links", createLinksRouter(dataSource, JWT_SECRET, undefined, { maxRequests: 5, windowMs: 60_000, now: () => nowMs }));
    app.use("/api/v1/auth", createUserAuthRouter(dataSource, JWT_SECRET));

    const started = await startServer(app);
    server = started.server;
    baseUrl = started.baseUrl;
  });

  afterEach(async () => {
    await closeServer(server);
    await dataSource.destroy();
  });

  it("rejects unauthenticated requests with 401", async () => {
    const res = await fetch(`${baseUrl}/api/v1/links/ingest-batch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ urls: ["https://www.instagram.com/p/ABC123/"] }),
    });
    expect(res.status).toBe(401);
  });

  it("rejects empty arrays, non-arrays, and >20 URLs with 400", async () => {
    const payloads = [
      {},
      { urls: "https://www.instagram.com/p/ABC123/" },
      { urls: [] },
      { urls: [""] },
      { urls: Array.from({ length: 21 }, (_, i) => `https://www.instagram.com/p/POST${i}/`) },
    ];

    for (const payload of payloads) {
      const res = await fetch(`${baseUrl}/api/v1/links/ingest-batch`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(400);
    }
  });

  it("queues new URLs, reports allDeduplicated: true on repeat, and false when mixed with a new URL", async () => {
    const firstRes = await fetch(`${baseUrl}/api/v1/links/ingest-batch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        urls: ["https://www.instagram.com/p/OLD111/?igsh=abc", "https://www.instagram.com/reel/OLD222/"],
      }),
    });
    expect(firstRes.status).toBe(202);
    const firstBody = (await firstRes.json()) as {
      results: Array<{ url: string; status: string; link_id?: string; deduplicated?: boolean }>;
      queuedCount: number;
      deduplicatedCount: number;
      failedCount: number;
      allDeduplicated: boolean;
    };
    expect(firstBody.queuedCount).toBe(2);
    expect(firstBody.deduplicatedCount).toBe(0);
    expect(firstBody.failedCount).toBe(0);
    expect(firstBody.allDeduplicated).toBe(false);
    expect(firstBody.results.every((r) => r.status === "queued" && Boolean(r.link_id))).toBe(true);

    const repeatRes = await fetch(`${baseUrl}/api/v1/links/ingest-batch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        urls: ["https://www.instagram.com/p/OLD111/", "https://www.instagram.com/reel/OLD222/"],
      }),
    });
    expect(repeatRes.status).toBe(200);
    const repeatBody = (await repeatRes.json()) as typeof firstBody;
    expect(repeatBody.queuedCount).toBe(0);
    expect(repeatBody.deduplicatedCount).toBe(2);
    expect(repeatBody.failedCount).toBe(0);
    expect(repeatBody.allDeduplicated).toBe(true);
    expect(repeatBody.results.every((r) => r.status === "deduplicated" && r.deduplicated === true)).toBe(true);

    // Re-saved old post in position #1 accompanied by a brand new post in position #2
    const mixedRes = await fetch(`${baseUrl}/api/v1/links/ingest-batch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        urls: ["https://www.instagram.com/p/OLD111/", "https://www.instagram.com/p/NEW333/"],
      }),
    });
    expect(mixedRes.status).toBe(202);
    const mixedBody = (await mixedRes.json()) as typeof firstBody;
    expect(mixedBody.queuedCount).toBe(1);
    expect(mixedBody.deduplicatedCount).toBe(1);
    expect(mixedBody.failedCount).toBe(0);
    expect(mixedBody.allDeduplicated).toBe(false);
    expect(mixedBody.results[0]?.status).toBe("deduplicated");
    expect(mixedBody.results[1]?.status).toBe("queued");
  });

  it("handles invalid URLs inside a batch without failing valid items", async () => {
    const res = await fetch(`${baseUrl}/api/v1/links/ingest-batch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        urls: ["not-a-valid-url", "https://www.instagram.com/p/VALID1/"],
      }),
    });
    expect(res.status).toBe(202);
    const body = (await res.json()) as {
      results: Array<{ url: string; status: string; error?: string; link_id?: string }>;
      queuedCount: number;
      deduplicatedCount: number;
      failedCount: number;
      allDeduplicated: boolean;
    };
    expect(body.queuedCount).toBe(1);
    expect(body.failedCount).toBe(1);
    expect(body.allDeduplicated).toBe(false);
    expect(body.results[0]?.status).toBe("invalid");
    expect(typeof body.results[0]?.error).toBe("string");
    expect(body.results[1]?.status).toBe("queued");
    expect(Boolean(body.results[1]?.link_id)).toBe(true);
  });

  it("returns 429 with Retry-After when per-user batch rate limit is exceeded", async () => {
    for (let i = 0; i < 5; i += 1) {
      const okRes = await fetch(`${baseUrl}/api/v1/links/ingest-batch`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ urls: [`https://www.instagram.com/p/RATE${i}/`] }),
      });
      expect(okRes.status).toBe(202);
    }

    const blockedRes = await fetch(`${baseUrl}/api/v1/links/ingest-batch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ urls: ["https://www.instagram.com/p/RATEOVER/"] }),
    });
    expect(blockedRes.status).toBe(429);
    expect(Number(blockedRes.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("POST /api/v1/auth/extension-token requires auth and issues a 30-day JWT", async () => {
    const unauthRes = await fetch(`${baseUrl}/api/v1/auth/extension-token`, {
      method: "POST",
    });
    expect(unauthRes.status).toBe(401);

    const res = await fetch(`${baseUrl}/api/v1/auth/extension-token`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; expiresIn: number };
    expect(body.expiresIn).toBe(DEFAULT_EXTENSION_TOKEN_TTL_SECONDS);

    const payload = verifyUserToken(body.token, JWT_SECRET);
    expect(payload.sub).toBe("user-1");
    expect(payload.exp - payload.iat).toBe(DEFAULT_EXTENSION_TOKEN_TTL_SECONDS);

    // Accepted by requireUserAuth on protected endpoints
    const linksRes = await fetch(`${baseUrl}/api/v1/links`, {
      headers: { Authorization: `Bearer ${body.token}` },
    });
    expect(linksRes.status).toBe(200);
  });
});

describe("CORS chrome-extension origin handling", () => {
  it("allows configured chrome-extension:// origin with credentials and rejects unconfigured origins", async () => {
    const allowedExtOrigin = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
    const app = createApp({
      corsOrigin: `http://localhost:3002,${allowedExtOrigin}`,
    });
    const { server, baseUrl } = await startServer(app);

    try {
      const allowedRes = await fetch(`${baseUrl}/`, {
        headers: { Origin: allowedExtOrigin },
      });
      expect(allowedRes.headers.get("access-control-allow-origin")).toBe(allowedExtOrigin);
      expect(allowedRes.headers.get("access-control-allow-credentials")).toBe("true");

      const deniedRes = await fetch(`${baseUrl}/`, {
        headers: { Origin: "chrome-extension://zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz" },
      });
      expect(deniedRes.headers.get("access-control-allow-origin")).toBeNull();
    } finally {
      await closeServer(server);
    }
  });

  it("does not enable credentials when wildcard CORS_ORIGIN is configured", async () => {
    const app = createApp({
      corsOrigin: "*",
    });
    const { server, baseUrl } = await startServer(app);

    try {
      const res = await fetch(`${baseUrl}/`, {
        headers: { Origin: "https://example.com" },
      });
      expect(res.headers.get("access-control-allow-credentials")).toBeNull();
    } finally {
      await closeServer(server);
    }
  });
});
