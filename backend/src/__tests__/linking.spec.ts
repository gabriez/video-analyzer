import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createReadWriteDb, runSqliteMigrations } from "../database/sqlite.js";
import { buildGitHubAuthUrl, type GitHubOAuthConfig, handleGitHubCallback, setGitHubTargetRepo } from "../services/linking/githubOAuth.js";
import { linkMegaAccount } from "../services/linking/megaLink.js";
import { generateTelegramLinkToken, verifyAndConsumeToken } from "../services/linking/telegramLink.js";
import { decryptSecret } from "../utils/crypto.js";

describe("Account Linking & OAuth Flows", () => {
  const encryptionKey = crypto.randomBytes(32).toString("hex");
  const stateSecret = "test-oauth-state-secret";
  let db: Database.Database;

  beforeEach(() => {
    db = createReadWriteDb(":memory:");
    runSqliteMigrations(db);
    db.prepare("INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)").run("user-1", "u1@example.com", "pw-hash");
  });

  afterEach(() => {
    db.close();
  });

  describe("Telegram One-Time Deep Link", () => {
    it("should generate a deep link and atomically verify & consume a valid OTP token once", () => {
      const { token, deepLink } = generateTelegramLinkToken(db, "user-1", "MyVideoBot");
      expect(deepLink).toBe(`https://t.me/MyVideoBot?start=${token}`);

      // First verification succeeds
      const firstResult = verifyAndConsumeToken(db, token, "99887766");
      expect(firstResult).toEqual({ ok: true, userId: "user-1" });

      const conn = db.prepare("SELECT provider, external_id FROM oauth_connections WHERE user_id = ? AND provider = 'telegram'").get("user-1") as {
        provider: string;
        external_id: string;
      };
      expect(conn).toEqual({ provider: "telegram", external_id: "99887766" });

      // Replay with same token fails
      const replayResult = verifyAndConsumeToken(db, token, "99887766");
      expect(replayResult).toEqual({ ok: false, reason: "invalid_or_expired" });
    });

    it("should reject an expired or unknown Telegram OTP token", () => {
      const { token } = generateTelegramLinkToken(db, "user-1", "MyVideoBot", -5);
      expect(verifyAndConsumeToken(db, token, "99887766")).toEqual({
        ok: false,
        reason: "invalid_or_expired",
      });

      expect(verifyAndConsumeToken(db, "non-existent-token", "99887766")).toEqual({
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
        db,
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

      const row = db
        .prepare("SELECT external_id, encrypted_credentials, metadata_json FROM oauth_connections WHERE user_id = ? AND provider = 'mega'")
        .get("user-1") as { external_id: string; encrypted_credentials: string; metadata_json: string };

      expect(row.external_id).toBe("mega@example.com");
      expect(row.encrypted_credentials).not.toContain(plaintextPassword);
      expect(row.metadata_json).toBe(JSON.stringify({ mega_folder: "/Vault/Videos" }));

      const decrypted = JSON.parse(decryptSecret(row.encrypted_credentials, encryptionKey)) as typeof mockSession;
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

      const callbackResult = await handleGitHubCallback(db, { code: "oauth-code-123", state }, ghConfig, {
        exchangeCode: async () => "gho_realAccessToken999",
        fetchUser: async () => ({ id: 424242, login: "octocat" }),
      });

      expect(callbackResult).toEqual({
        userId: "user-1",
        githubId: "424242",
        login: "octocat",
      });

      setGitHubTargetRepo(db, "user-1", "octocat/obsidian-vault");

      const row = db
        .prepare("SELECT external_id, encrypted_credentials, metadata_json FROM oauth_connections WHERE user_id = ? AND provider = 'github'")
        .get("user-1") as { external_id: string; encrypted_credentials: string; metadata_json: string };

      expect(row.external_id).toBe("424242");
      expect(decryptSecret(row.encrypted_credentials, encryptionKey)).toBe("gho_realAccessToken999");
      expect(JSON.parse(row.metadata_json)).toEqual({
        login: "octocat",
        repo: "octocat/obsidian-vault",
      });
    });

    it("should reject callback with invalid or tampered state", async () => {
      const { state } = buildGitHubAuthUrl("user-1", ghConfig);
      const tamperedState = `${state}tampered`;

      await expect(
        handleGitHubCallback(db, { code: "oauth-code-123", state: tamperedState }, ghConfig, {
          exchangeCode: async () => "gho_neverCalled",
          fetchUser: async () => ({ id: 1, login: "nobody" }),
        }),
      ).rejects.toThrow();
    });
  });
});
