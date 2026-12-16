import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => ({
  requestUrl: vi.fn(),
}));

import { BackendClient } from "../../api/backendClient";
import { syncNotesToVault, type VaultAdapterLike, type VaultFileLike } from "../../sync/noteSync";
import { DEFAULT_SETTINGS, type VideoAnalyzerSettings } from "../../types";

class InMemoryVault implements VaultAdapterLike {
  readonly folders = new Set<string>();
  readonly files = new Map<string, string>();

  getAbstractFileByPath(path: string): VaultFileLike | null {
    if (this.files.has(path) || this.folders.has(path)) {
      return { path };
    }
    return null;
  }

  async createFolder(path: string): Promise<void> {
    this.folders.add(path);
  }

  async create(path: string, data: string): Promise<VaultFileLike> {
    this.files.set(path, data);
    return { path };
  }

  async modify(file: VaultFileLike, data: string): Promise<void> {
    this.files.set(file.path, data);
  }
}

describe("syncNotesToVault", () => {
  it("creates new notes under <targetFolder>/<platform>/<category>/<title>.md and skips unchanged on second run", async () => {
    const requestFn = vi.fn(async (req: { url: string }) => {
      if (req.url.includes("/api/v1/links?")) {
        return {
          status: 200,
          json: {
            items: [
              {
                id: "id-1",
                platform: "youtube",
                canonical_url: "https://youtube.com/watch?v=1",
                creator: "Creator",
                title: "Obsidian Sync",
                category: "DevTools",
                tags_json: '["obsidian"]',
                summary_tldr: "Summary",
                status: "completed",
                error_message: null,
                created_at: "2026-12-15T10:00:00Z",
                updated_at: "2026-12-15T10:05:00Z",
              },
            ],
            pagination: { page: 1, limit: 50, total: 1 },
          },
        };
      }

      return {
        status: 200,
        json: {
          link: {
            id: "id-1",
            platform: "youtube",
            canonical_url: "https://youtube.com/watch?v=1",
            creator: "Creator",
            title: "Obsidian Sync",
            category: "DevTools",
            tags_json: '["obsidian"]',
            summary_tldr: "Summary",
            status: "completed",
            error_message: null,
            created_at: "2026-12-15T10:00:00Z",
            updated_at: "2026-12-15T10:05:00Z",
          },
          chunks: [],
          markdown_preview: "## Section\n\nContent",
        },
      };
    });

    const client = new BackendClient(requestFn as never);
    const vault = new InMemoryVault();
    const settings: VideoAnalyzerSettings = {
      ...DEFAULT_SETTINGS,
      backendUrl: "http://localhost:3000",
      jwtToken: "jwt-token",
      syncedLinks: {},
    };
    const saveSettings = vi.fn(async () => {});

    const first = await syncNotesToVault(client, vault, settings, saveSettings);
    expect(first).toEqual({ created: 1, updated: 0, skipped: 0, totalProcessed: 1 });
    expect(vault.files.has("Video Analyzer/youtube/DevTools/Obsidian Sync.md")).toBe(true);
    expect(vault.folders.has("Video Analyzer/youtube/DevTools")).toBe(true);
    expect(saveSettings).toHaveBeenCalledTimes(1);

    // Second run with same updated_at should skip without fetching detail
    const second = await syncNotesToVault(client, vault, settings, saveSettings);
    expect(second).toEqual({ created: 0, updated: 0, skipped: 1, totalProcessed: 1 });
    expect(saveSettings).toHaveBeenCalledTimes(1);
  });

  it("follows next_cursor across multiple pages", async () => {
    const requestFn = vi.fn(async (req: { url: string }) => {
      if (req.url.includes("/api/v1/links?") && !req.url.includes("cursor=")) {
        return {
          status: 200,
          json: {
            items: [
              {
                id: "id-1",
                platform: "youtube",
                canonical_url: "https://youtube.com/watch?v=1",
                creator: null,
                title: "First",
                category: "Tech",
                tags_json: "[]",
                summary_tldr: null,
                status: "completed",
                error_message: null,
                created_at: "2026-12-15T10:00:00Z",
                updated_at: "2026-12-15T10:00:00Z",
              },
            ],
            pagination: { page: 1, limit: 50, total: 2, has_more: true, next_cursor: "cursor-page-2" },
          },
        };
      }

      if (req.url.includes("cursor=cursor-page-2")) {
        return {
          status: 200,
          json: {
            items: [
              {
                id: "id-2",
                platform: "tiktok",
                canonical_url: "https://tiktok.com/@a/video/2",
                creator: null,
                title: "Second",
                category: "AI",
                tags_json: "[]",
                summary_tldr: null,
                status: "completed",
                error_message: null,
                created_at: "2026-12-14T10:00:00Z",
                updated_at: "2026-12-14T10:00:00Z",
              },
            ],
            pagination: { page: 1, limit: 50, total: 2, has_more: false, next_cursor: null },
          },
        };
      }

      const id = req.url.endsWith("id-1") ? "id-1" : "id-2";
      return {
        status: 200,
        json: {
          link: {
            id,
            platform: id === "id-1" ? "youtube" : "tiktok",
            canonical_url: `https://example.com/${id}`,
            creator: null,
            title: id === "id-1" ? "First" : "Second",
            category: id === "id-1" ? "Tech" : "AI",
            tags_json: "[]",
            summary_tldr: null,
            status: "completed",
            error_message: null,
            created_at: "2026-12-15T10:00:00Z",
            updated_at: "2026-12-15T10:00:00Z",
          },
          chunks: [],
          markdown_preview: "Body",
        },
      };
    });

    const client = new BackendClient(requestFn as never);
    const vault = new InMemoryVault();
    const settings: VideoAnalyzerSettings = { ...DEFAULT_SETTINGS, jwtToken: "jwt", syncedLinks: {} };

    const res = await syncNotesToVault(client, vault, settings, async () => {});
    expect(res).toEqual({ created: 2, updated: 0, skipped: 0, totalProcessed: 2 });
    expect(vault.files.has("Video Analyzer/youtube/Tech/First.md")).toBe(true);
    expect(vault.files.has("Video Analyzer/tiktok/AI/Second.md")).toBe(true);
  });
});
