import "reflect-metadata";

import type { Server } from "node:http";
import express from "express";
import type { DataSource } from "typeorm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createSqliteDataSource } from "../../database/appDataSource.js";
import { AnalyzedLinkEntity } from "../../database/entities/AnalyzedLinkEntity.js";
import { UserEntity } from "../../database/entities/UserEntity.js";
import { signUserToken } from "../../middleware/auth.js";
import { createLinksRouter } from "../../routes/linksRoutes.js";

describe("GET /api/v1/links cursor pagination", () => {
  let dataSource: DataSource;
  let server: Server;
  let baseUrl: string;
  let token: string;

  beforeEach(async () => {
    dataSource = createSqliteDataSource(":memory:");
    dataSource.setOptions({ synchronize: true });
    await dataSource.initialize();

    await dataSource.getRepository(UserEntity).save({
      id: "user-1",
      email: "test@example.com",
      passwordHash: "hash",
    });
    token = signUserToken("user-1", "test-secret");

    await dataSource.getRepository(AnalyzedLinkEntity).save([
      {
        id: "link-1",
        userId: "user-1",
        platform: "youtube",
        canonicalUrl: "https://youtu.be/1",
        title: "First",
        category: "Tech",
        status: "completed",
        createdAt: "2026-12-01T10:00:00Z",
        updatedAt: "2026-12-01T10:00:00Z",
      },
      {
        id: "link-2",
        userId: "user-1",
        platform: "youtube",
        canonicalUrl: "https://youtu.be/2",
        title: "Second",
        category: "Tech",
        status: "completed",
        createdAt: "2026-12-01T10:00:00Z",
        updatedAt: "2026-12-01T10:00:00Z",
      },
      {
        id: "link-3",
        userId: "user-1",
        platform: "tiktok",
        canonicalUrl: "https://tiktok.com/3",
        title: "Third",
        category: "AI",
        status: "completed",
        createdAt: "2026-12-02T10:00:00Z",
        updatedAt: "2026-12-02T10:00:00Z",
      },
    ]);

    const app = express();
    app.use("/api/v1/links", createLinksRouter(dataSource, "test-secret"));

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

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    await dataSource.destroy();
  });

  it("paginates deterministically using index cursor without skipping ties", async () => {
    const page1Res = await fetch(`${baseUrl}/api/v1/links?limit=2`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(page1Res.status).toBe(200);
    const page1 = (await page1Res.json()) as {
      items: Array<{ id: string }>;
      pagination: { has_more: boolean; next_cursor: string | null };
    };
    expect(page1.items.map((i) => i.id)).toEqual(["link-3", "link-2"]);
    expect(page1.pagination.has_more).toBe(true);
    expect(typeof page1.pagination.next_cursor).toBe("string");

    const page2Res = await fetch(`${baseUrl}/api/v1/links?limit=2&cursor=${encodeURIComponent(page1.pagination.next_cursor ?? "")}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(page2Res.status).toBe(200);
    const page2 = (await page2Res.json()) as {
      items: Array<{ id: string }>;
      pagination: { has_more: boolean; next_cursor: string | null };
    };
    expect(page2.items.map((i) => i.id)).toEqual(["link-1"]);
    expect(page2.pagination.has_more).toBe(false);
    expect(page2.pagination.next_cursor).toBeNull();
  });

  it("returns 400 for malformed cursor", async () => {
    const res = await fetch(`${baseUrl}/api/v1/links?cursor=invalid-base64`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("Invalid cursor");
  });
});
