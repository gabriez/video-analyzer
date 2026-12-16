import "reflect-metadata";

import { DataSource } from "typeorm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AnalyzedLinkEntity } from "../../database/entities/AnalyzedLinkEntity.js";
import { NoteChunkEntity } from "../../database/entities/NoteChunkEntity.js";
import { OAuthConnectionEntity } from "../../database/entities/OAuthConnectionEntity.js";
import { TelegramLinkTokenEntity } from "../../database/entities/TelegramLinkTokenEntity.js";
import { UserEntity } from "../../database/entities/UserEntity.js";
import {
  AnalyzedLinkRepository,
  NoteChunkRepository,
  OAuthConnectionRepository,
  TelegramLinkTokenRepository,
  UserRepository,
} from "../../database/repositories/index.js";

describe("TypeORM Repositories", () => {
  let dataSource: DataSource;
  let userRepo: UserRepository;
  let oauthRepo: OAuthConnectionRepository;
  let telegramRepo: TelegramLinkTokenRepository;
  let linkRepo: AnalyzedLinkRepository;
  let chunkRepo: NoteChunkRepository;

  beforeEach(async () => {
    dataSource = new DataSource({
      type: "better-sqlite3",
      database: ":memory:",
      synchronize: true,
      entities: [UserEntity, OAuthConnectionEntity, TelegramLinkTokenEntity, AnalyzedLinkEntity, NoteChunkEntity],
    });
    await dataSource.initialize();

    userRepo = new UserRepository(dataSource);
    oauthRepo = new OAuthConnectionRepository(dataSource);
    telegramRepo = new TelegramLinkTokenRepository(dataSource);
    linkRepo = new AnalyzedLinkRepository(dataSource);
    chunkRepo = new NoteChunkRepository(dataSource);
  });

  afterEach(async () => {
    await dataSource.destroy();
  });

  it("creates and queries users, oauth connections, and telegram link tokens", async () => {
    const user = await userRepo.createUser({
      id: "u-1",
      email: "Test@Example.com",
      passwordHash: "hashed",
    });
    expect(user.email).toBe("test@example.com");
    expect((await userRepo.findByEmail("TEST@example.com"))?.id).toBe("u-1");

    await oauthRepo.upsertConnection({
      id: "oa-1",
      userId: "u-1",
      provider: "github",
      externalId: "gh-123",
      metadataJson: '{"login":"dev"}',
    });
    await oauthRepo.upsertConnection({
      id: "oa-2",
      userId: "u-1",
      provider: "github",
      externalId: "gh-456",
    });
    const connections = await oauthRepo.listByUser("u-1");
    expect(connections).toHaveLength(1);
    expect(connections[0]?.externalId).toBe("gh-456");

    await telegramRepo.createToken({
      tokenHash: "tok-hash",
      userId: "u-1",
      expiresAt: "2026-12-31T00:00:00Z",
    });
    await telegramRepo.markUsed("tok-hash", "2026-12-16T00:00:00Z");
    const token = await telegramRepo.findByTokenHash("tok-hash");
    expect(token?.usedAt).toBe("2026-12-16T00:00:00Z");
  });

  it("manages analyzed links with cursor pagination and replaces note chunks transactionally", async () => {
    await userRepo.createUser({ id: "u-1", email: "user@example.com", passwordHash: "hash" });

    await linkRepo.createQueuedLink({ id: "a-1", userId: "u-1", platform: "youtube", canonicalUrl: "https://youtu.be/1" });
    await linkRepo.createQueuedLink({ id: "a-2", userId: "u-1", platform: "tiktok", canonicalUrl: "https://tiktok.com/2" });
    await linkRepo.createQueuedLink({ id: "a-3", userId: "u-1", platform: "youtube", canonicalUrl: "https://youtu.be/3" });

    // Force deterministic createdAt values to verify tie-breaking by id
    await dataSource.getRepository(AnalyzedLinkEntity).update({ id: "a-1" }, { createdAt: "2026-12-01T10:00:00Z" });
    await dataSource.getRepository(AnalyzedLinkEntity).update({ id: "a-2" }, { createdAt: "2026-12-01T10:00:00Z" });
    await dataSource.getRepository(AnalyzedLinkEntity).update({ id: "a-3" }, { createdAt: "2026-12-02T10:00:00Z" });

    await linkRepo.markCompleted("a-3", { title: "Third", category: "AI" });

    const page1 = await linkRepo.listByUser("u-1", { limit: 2 });
    expect(page1.items.map((i) => i.id)).toEqual(["a-3", "a-2"]);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).toEqual({ createdAt: "2026-12-01T10:00:00Z", id: "a-2" });

    const page2 = await linkRepo.listByUser("u-1", { limit: 2, cursor: page1.nextCursor });
    expect(page2.items.map((i) => i.id)).toEqual(["a-1"]);
    expect(page2.hasMore).toBe(false);
    expect(page2.nextCursor).toBeNull();

    await chunkRepo.replaceForLink("a-3", "u-1", [
      { sectionTitle: "Intro", chunkText: "Hello" },
      { sectionTitle: "Details", chunkText: "World" },
    ]);
    const chunks = await chunkRepo.findByLinkIdForUser("a-3", "u-1");
    expect(chunks).toHaveLength(2);
    expect(chunks[0]?.sectionTitle).toBe("Intro");
  });
});
