import "reflect-metadata";

import crypto from "node:crypto";
import type { DataSource } from "typeorm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createSqliteDataSource } from "../../../database/appDataSource.js";
import { OAuthConnectionEntity } from "../../../database/entities/OAuthConnectionEntity.js";
import { UserEntity } from "../../../database/entities/UserEntity.js";
import { buildGitHubAuthUrl, type GitHubOAuthConfig, handleGitHubCallback, setGitHubTargetRepo } from "../../../services/linking/githubOAuth.js";
import { linkMegaAccount } from "../../../services/linking/megaLink.js";
import { generateTelegramLinkToken, verifyAndConsumeToken } from "../../../services/linking/telegramLink.js";
import { decryptSecret } from "../../../utils/crypto.js";

describe("Account Linking & OAuth Flows", () => {
  const encryptionKey = crypto.randomBytes(32).toString("hex");
  const stateSecret = "test-oauth-state-secret";
  let dataSource: DataSource;

  beforeEach(async () => {
    dataSource = createSqliteDataSource(":memory:");
    dataSource.setOptions({ synchronize: true });
    await dataSource.initialize();
    await dataSource.getRepository(UserEntity).save({
      id: "user-1",
      email: "u1@example.com",
      passwordHash: "pw-hash",
    });
  });

  afterEach(async () => {
    await dataSource.destroy();
  });

  describe("Telegram One-Time Deep Link", () => {
    it("should generate a deep link and atomically verify & consume a valid OTP token once", async () => {
      const { token, deepLink } = await generateTelegramLinkToken(dataSource, "user-1", "MyVideoBot");
      expect(deepLink).toBe(`https://t.me/MyVideoBot?start=${token}`);

      // First verification succeeds
      const firstResult = await verifyAndConsumeToken(dataSource, token, "99887766");
      expect(firstResult).toEqual({ ok: true, userId: "user-1" });

      const conn = await dataSource.getRepository(OAuthConnectionEntity).findOne({
        where: { userId: "user-1", provider: "telegram" },
      });
      expect(conn?.provider).toBe("telegram");
      expect(conn?.externalId).toBe("99887766");

      // Replay with same token fails
      const replayResult = await verifyAndConsumeToken(dataSource, token, "99887766");
      expect(replayResult).toEqual({ ok: false, reason: "invalid_or_expired" });
    });

    it("should reject an expired or unknown Telegram OTP token", async () => {
      const { token } = await generateTelegramLinkToken(dataSource, "user-1", "MyVideoBot", -5);
      expect(await verifyAndConsumeToken(dataSource, token, "99887766")).toEqual({
        ok: false,
        reason: "invalid_or_expired",
      });

      expect(await verifyAndConsumeToken(dataSource, "non-existent-token", "99887766")).toEqual({
        ok: false,
        reason: "invalid_or_expired",
      });
    });
  });

  describe("Mega Session Linking", () => {
    it("should encrypt serialized Storage.toJSON() and never persist plaintext password", async () => {
      const mockSession = { sid: "mega-sid-abc", k: "mega-master-key", u: "mega-uid" };
      const plaintextPassword = "super-secret-mega-password";

      const result = await linkMegaAccount(
        dataSource,
        {
          userId: "user-1",
          email: "mega@example.com",
          password: plaintextPassword,
          megaFolder: "/Vault/Videos",
          encryptionKey,
        },
        () => ({
          ready: Promise.resolve(),
          toJSON: () => mockSession,
        }),
      );

      expect(result).toEqual({
        userId: "user-1",
        email: "mega@example.com",
        megaFolder: "/Vault/Videos",
      });

      const row = await dataSource.getRepository(OAuthConnectionEntity).findOne({
        where: { userId: "user-1", provider: "mega" },
      });
      if (!row?.encryptedCredentials) throw new Error("Expected mega connection row");

      expect(row.externalId).toBe("mega@example.com");
      expect(row.encryptedCredentials).not.toContain(plaintextPassword);
      expect(row.metadataJson).toBe(JSON.stringify({ mega_folder: "/Vault/Videos" }));

      const decrypted = JSON.parse(decryptSecret(row.encryptedCredentials, encryptionKey)) as typeof mockSession;
      expect(decrypted).toEqual(mockSession);
    });
  });

  describe("GitHub OAuth 2.0", () => {
    const ghConfig: GitHubOAuthConfig = {
      clientId: "gh-client-id",
      clientSecret: "gh-client-secret",
      callbackUrl: "https://app.example.com/api/oauth/github/callback",
      stateSecret,
      encryptionKey,
    };

    it("should build auth URL, handle callback, store encrypted token, and set target repo", async () => {
      const { url, state } = buildGitHubAuthUrl("user-1", ghConfig);
      const parsed = new URL(url);
      expect(parsed.origin).toBe("https://github.com");
      expect(parsed.searchParams.get("scope")).toBe("repo");
      expect(parsed.searchParams.get("state")).toBe(state);

      const callbackResult = await handleGitHubCallback(dataSource, { code: "oauth-code-123", state }, ghConfig, {
        exchangeCode: async () => "gho_realAccessToken999",
        fetchUser: async () => ({ id: 424242, login: "octocat" }),
      });

      expect(callbackResult).toEqual({
        userId: "user-1",
        githubId: "424242",
        login: "octocat",
      });

      await setGitHubTargetRepo(dataSource, "user-1", "octocat/obsidian-vault");

      const row = await dataSource.getRepository(OAuthConnectionEntity).findOne({
        where: { userId: "user-1", provider: "github" },
      });
      if (!row?.encryptedCredentials) throw new Error("Expected github connection row");

      expect(row.externalId).toBe("424242");
      expect(decryptSecret(row.encryptedCredentials, encryptionKey)).toBe("gho_realAccessToken999");
      expect(JSON.parse(row.metadataJson)).toEqual({
        login: "octocat",
        repo: "octocat/obsidian-vault",
      });
    });

    it("should reject callback with invalid or tampered state", async () => {
      const { state } = buildGitHubAuthUrl("user-1", ghConfig);
      const tamperedState = `${state}tampered`;

      await expect(
        handleGitHubCallback(dataSource, { code: "oauth-code-123", state: tamperedState }, ghConfig, {
          exchangeCode: async () => "gho_neverCalled",
          fetchUser: async () => ({ id: 1, login: "nobody" }),
        }),
      ).rejects.toThrow();
    });
  });
});
