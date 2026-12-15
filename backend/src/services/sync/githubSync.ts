import crypto from "node:crypto";

import { decryptSecret } from "../../utils/crypto.js";

export interface GitHubSyncInput {
  encryptedCredentials: string;
  repo: string;
  socialMedia: string;
  category: string;
  slug: string;
  markdownContent: string;
  encryptionKey: string;
  commitMessage?: string;
}

export interface GitHubSyncResult {
  github_path: string;
  github_commit_sha: string;
}

export interface GitHubContentsClient {
  putFile(params: {
    token: string;
    repo: string;
    path: string;
    message: string;
    contentBase64: string;
  }): Promise<{ status: number; commitSha?: string; errorMessage?: string }>;
}

const defaultGitHubContentsClient: GitHubContentsClient = {
  async putFile({ token, repo, path, message, contentBase64 }) {
    const response = await fetch(`https://api.github.com/repos/${repo}/contents/${path}`, {
      method: "PUT",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "User-Agent": "video-analyzer",
      },
      body: JSON.stringify({
        message,
        content: contentBase64,
      }),
    });

    if (response.status === 200 || response.status === 201) {
      const data = (await response.json()) as { commit?: { sha?: string } };
      return { status: response.status, commitSha: data.commit?.sha };
    }

    const errText = await response.text().catch(() => "");
    return { status: response.status, errorMessage: errText };
  },
};

/**
 * Strictly sanitizes AI-generated path segments against path traversal and invalid characters.
 * Guarantees output matches `^[a-z0-9-]+$`.
 */
export function sanitizePathSegment(raw: string, fallback = "note"): string {
  const cleaned = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\.\./g, "-")
    .replace(/[/\\]/g, "-")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Commits an Obsidian Markdown note to GitHub using create-only semantics.
 * Never passes `sha` (no overwrites). On `422` collision, retries with a short unique suffix.
 */
export async function pushNoteToGitHub(
  input: GitHubSyncInput,
  client: GitHubContentsClient = defaultGitHubContentsClient,
): Promise<GitHubSyncResult> {
  if (!/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(input.repo)) {
    throw new Error("Invalid GitHub repository format; expected 'owner/repo'");
  }

  const token = decryptSecret(input.encryptedCredentials, input.encryptionKey);
  const socialMedia = sanitizePathSegment(input.socialMedia, "other");
  const category = sanitizePathSegment(input.category, "general");
  const baseSlug = sanitizePathSegment(input.slug, "note");
  const contentBase64 = Buffer.from(input.markdownContent, "utf8").toString("base64");
  const message = input.commitMessage ?? `docs: add note ${baseSlug}`;

  const maxAttempts = 4;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const suffix = attempt === 0 ? "" : `-${crypto.randomBytes(3).toString("hex")}`;
    const candidatePath = `${socialMedia}/${category}/${baseSlug}${suffix}.md`;

    const res = await client.putFile({
      token,
      repo: input.repo,
      path: candidatePath,
      message,
      contentBase64,
    });

    if (res.status === 200 || res.status === 201) {
      if (!res.commitSha) {
        throw new Error(`GitHub Contents API succeeded for ${candidatePath} without commit SHA`);
      }
      return {
        github_path: candidatePath,
        github_commit_sha: res.commitSha,
      };
    }

    if (res.status === 422 && attempt < maxAttempts - 1) {
      continue;
    }

    throw new Error(`GitHub sync failed (${res.status}) for ${candidatePath}: ${res.errorMessage ?? "unknown error"}`);
  }

  throw new Error("GitHub sync failed after collision retries");
}
