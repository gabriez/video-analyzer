import crypto from "node:crypto";
import type Database from "better-sqlite3";

import { isTokenValid } from "../../middleware/auth.js";
import { encryptSecret } from "../../utils/crypto.js";

export interface GitHubOAuthConfig {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
  stateSecret: string;
  encryptionKey: string;
}

export interface GitHubHttpClient {
  exchangeCode(code: string, config: GitHubOAuthConfig): Promise<string>;
  fetchUser(accessToken: string): Promise<{ id: number; login: string }>;
}

const defaultGitHubHttpClient: GitHubHttpClient = {
  async exchangeCode(code: string, config: GitHubOAuthConfig): Promise<string> {
    const response = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: config.callbackUrl,
      }),
    });

    if (!response.ok) {
      throw new Error(`GitHub token exchange failed with status ${response.status}`);
    }

    const data = (await response.json()) as { access_token?: string; error?: string };
    if (!data.access_token) {
      throw new Error(`GitHub token exchange error: ${data.error ?? "missing access_token"}`);
    }
    return data.access_token;
  },

  async fetchUser(accessToken: string): Promise<{ id: number; login: string }> {
    const response = await fetch("https://api.github.com/user", {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${accessToken}`,
        "User-Agent": "video-analyzer",
      },
    });

    if (!response.ok) {
      throw new Error(`GitHub user fetch failed with status ${response.status}`);
    }

    const data = (await response.json()) as { id?: number; login?: string };
    if (typeof data.id !== "number" || typeof data.login !== "string") {
      throw new Error("Invalid GitHub user response");
    }
    return { id: data.id, login: data.login };
  },
};

export function signOAuthState(userId: string, secret: string, ttlSeconds = 600): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      nonce: crypto.randomBytes(12).toString("base64url"),
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    }),
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyOAuthState(state: string, secret: string): { userId: string } {
  const parts = state.split(".");
  if (parts.length !== 2) {
    throw new Error("Invalid OAuth state format");
  }
  const [payload, sig] = parts;
  if (!payload || !sig) {
    throw new Error("Invalid OAuth state format");
  }

  const expectedSig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  if (!isTokenValid(sig, expectedSig)) {
    throw new Error("Invalid OAuth state signature");
  }

  const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { uid?: string; exp?: number };
  if (typeof parsed.uid !== "string" || typeof parsed.exp !== "number") {
    throw new Error("Invalid OAuth state payload");
  }
  if (parsed.exp <= Math.floor(Date.now() / 1000)) {
    throw new Error("OAuth state expired");
  }

  return { userId: parsed.uid };
}

/**
 * Builds the GitHub OAuth 2.0 authorization URL with signed CSRF state and `repo` scope.
 */
export function buildGitHubAuthUrl(
  userId: string,
  config: Pick<GitHubOAuthConfig, "clientId" | "callbackUrl" | "stateSecret">,
): {
  url: string;
  state: string;
} {
  const state = signOAuthState(userId, config.stateSecret);
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.callbackUrl);
  url.searchParams.set("scope", "repo");
  url.searchParams.set("state", state);

  return { url: url.toString(), state };
}

/**
 * Validates OAuth state, exchanges code for token, fetches GitHub user,
 * and upserts the encrypted credential in `oauth_connections`.
 */
export async function handleGitHubCallback(
  db: Database.Database,
  params: { code: string; state: string },
  config: GitHubOAuthConfig,
  httpClient: GitHubHttpClient = defaultGitHubHttpClient,
): Promise<{ userId: string; githubId: string; login: string }> {
  const { userId } = verifyOAuthState(params.state, config.stateSecret);
  const accessToken = await httpClient.exchangeCode(params.code, config);
  const ghUser = await httpClient.fetchUser(accessToken);

  const encryptedCredentials = encryptSecret(accessToken, config.encryptionKey);
  const externalId = String(ghUser.id);
  const connectionId = crypto.randomUUID();

  db.prepare(
    `INSERT INTO oauth_connections (id, user_id, provider, external_id, encrypted_credentials, metadata_json, updated_at)
     VALUES (?, ?, 'github', ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id, provider) DO UPDATE SET
       external_id = excluded.external_id,
       encrypted_credentials = excluded.encrypted_credentials,
       updated_at = datetime('now')`,
  ).run(connectionId, userId, externalId, encryptedCredentials, JSON.stringify({ login: ghUser.login }));

  return { userId, githubId: externalId, login: ghUser.login };
}

/**
 * Configures the target GitHub repository (`owner/vault`) on an existing GitHub connection.
 */
export function setGitHubTargetRepo(db: Database.Database, userId: string, repo: string): void {
  if (!/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(repo)) {
    throw new Error("Repository must be in 'owner/repo' format");
  }

  const row = db.prepare("SELECT metadata_json FROM oauth_connections WHERE user_id = ? AND provider = 'github'").get(userId) as
    | { metadata_json: string }
    | undefined;

  if (!row) {
    throw new Error("GitHub account is not linked for this user");
  }

  const existingMeta = JSON.parse(row.metadata_json || "{}") as Record<string, unknown>;
  const updatedMeta = JSON.stringify({ ...existingMeta, repo });

  db.prepare("UPDATE oauth_connections SET metadata_json = ?, updated_at = datetime('now') WHERE user_id = ? AND provider = 'github'").run(
    updatedMeta,
    userId,
  );
}
