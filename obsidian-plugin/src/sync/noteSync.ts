import type { BackendClient } from "../api/backendClient";
import type { SyncedLinkRecord, VideoAnalyzerSettings } from "../types";
import { buildNotePath, formatLinkAsMarkdown } from "./noteFormatter";

export interface VaultFileLike {
  path: string;
}

export interface VaultAdapterLike {
  getAbstractFileByPath(path: string): VaultFileLike | null;
  createFolder(path: string): Promise<unknown>;
  create(path: string, data: string): Promise<VaultFileLike>;
  modify(file: VaultFileLike, data: string): Promise<void>;
}

export interface SyncResult {
  created: number;
  updated: number;
  skipped: number;
  totalProcessed: number;
}

async function ensureFolderHierarchy(vault: VaultAdapterLike, filePath: string): Promise<void> {
  const parts = filePath.split("/");
  parts.pop(); // remove filename

  let current = "";
  for (const part of parts) {
    if (!part) continue;
    current = current ? `${current}/${part}` : part;
    if (!vault.getAbstractFileByPath(current)) {
      await vault.createFolder(current);
    }
  }
}

function isFileLike(entry: VaultFileLike | null): entry is VaultFileLike {
  return entry !== null && "path" in entry;
}

/**
 * Pulls completed video analyses from the backend and writes them into the Obsidian Vault.
 */
export async function syncNotesToVault(
  client: BackendClient,
  vault: VaultAdapterLike,
  settings: VideoAnalyzerSettings,
  saveSettings: () => Promise<void>,
): Promise<SyncResult> {
  if (!settings.backendUrl.trim() || !settings.jwtToken.trim()) {
    throw new Error("Backend URL and authentication token are required before syncing.");
  }

  const result: SyncResult = {
    created: 0,
    updated: 0,
    skipped: 0,
    totalProcessed: 0,
  };

  let page = 1;
  let cursor: string | null | undefined = null;
  const limit = 50;
  let hasMore = true;

  while (hasMore) {
    const response = await client.listCompletedLinks(settings.backendUrl, settings.jwtToken, page, limit, cursor);

    for (const item of response.items) {
      result.totalProcessed += 1;
      const existingRecord: SyncedLinkRecord | undefined = settings.syncedLinks[item.id];
      const targetPath = buildNotePath(settings.targetFolder, item);
      const existingFile = vault.getAbstractFileByPath(targetPath);

      if (existingRecord && existingRecord.updatedAt === item.updated_at && existingFile) {
        result.skipped += 1;
        continue;
      }

      const detail = await client.getLinkDetail(settings.backendUrl, settings.jwtToken, item.id);
      const markdown = formatLinkAsMarkdown(detail);

      await ensureFolderHierarchy(vault, targetPath);

      if (isFileLike(existingFile)) {
        await vault.modify(existingFile, markdown);
        result.updated += 1;
      } else {
        await vault.create(targetPath, markdown);
        result.created += 1;
      }

      settings.syncedLinks[item.id] = {
        updatedAt: item.updated_at,
        filePath: targetPath,
      };
    }

    if (response.pagination.next_cursor) {
      cursor = response.pagination.next_cursor;
      hasMore = true;
    } else if (typeof response.pagination.has_more === "boolean") {
      hasMore = response.pagination.has_more;
    } else {
      const totalFetched = page * limit;
      hasMore = totalFetched < response.pagination.total && response.items.length > 0;
      page += 1;
    }
  }

  if (result.created > 0 || result.updated > 0) {
    await saveSettings();
  }

  return result;
}
