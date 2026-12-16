import { Storage } from "megajs";

import { decryptSecret } from "../../utils/crypto.js";
import { sanitizePathSegment } from "./githubSync.js";

export class MegaSessionExpiredError extends Error {
  constructor(
    message = "Mega session is expired or revoked; please re-link your Mega account",
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "MegaSessionExpiredError";
  }
}

export interface MegaFileNodeLike {
  name?: string;
  directory?: boolean;
  nodeId?: string;
  children?: MegaFileNodeLike[];
  mkdir?(name: string): Promise<MegaFileNodeLike>;
  upload?(options: { name: string; size: number }, data: Buffer): { complete: Promise<{ nodeId?: string }> };
}

export interface MegaStorageSyncLike {
  root: MegaFileNodeLike;
  reload(): Promise<unknown>;
}

export type RestoreMegaStorageFn = (sessionJson: unknown) => MegaStorageSyncLike;

const defaultRestoreStorage: RestoreMegaStorageFn = (sessionJson) => {
  return Storage.fromJSON(sessionJson as Parameters<typeof Storage.fromJSON>[0]) as unknown as MegaStorageSyncLike;
};

export interface MegaSyncInput {
  encryptedCredentials: string;
  megaFolder?: string;
  fileName: string;
  content: string | Buffer;
  encryptionKey: string;
}

async function ensureMegaFolder(root: MegaFileNodeLike, folderPath: string): Promise<MegaFileNodeLike> {
  const segments = folderPath
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== "." && s !== "..");

  let current: MegaFileNodeLike = root;
  for (const segment of segments) {
    const existing = current.children?.find((child) => child.directory && child.name === segment);
    if (existing) {
      current = existing;
      continue;
    }
    if (!current.mkdir) {
      throw new Error(`Cannot create Mega folder '${segment}': mkdir not supported on node`);
    }
    current = await current.mkdir(segment);
  }
  return current;
}

/**
 * Restores an encrypted Mega session with `Storage.fromJSON()`, reloads it,
 * ensures the target folder exists, and uploads the file.
 */
export async function pushNoteToMega(
  input: MegaSyncInput,
  restoreStorage: RestoreMegaStorageFn = defaultRestoreStorage,
): Promise<{ mega_file_id: string }> {
  const decryptedJson = decryptSecret(input.encryptedCredentials, input.encryptionKey);
  const sessionData = JSON.parse(decryptedJson) as unknown;

  let storage: MegaStorageSyncLike;
  try {
    storage = restoreStorage(sessionData);
    await storage.reload();
  } catch (error) {
    throw new MegaSessionExpiredError("Mega session expired or invalid during reload", error);
  }

  const targetFolder = await ensureMegaFolder(storage.root, input.megaFolder ?? "/VideoNotes");
  if (!targetFolder.upload) {
    throw new Error("Target Mega folder does not support upload");
  }

  const safeBase = sanitizePathSegment(input.fileName.replace(/\.md$/i, ""), "note");
  const safeFileName = `${safeBase}.md`;
  const dataBuffer = typeof input.content === "string" ? Buffer.from(input.content, "utf8") : input.content;

  const uploaded = await targetFolder.upload({ name: safeFileName, size: dataBuffer.length }, dataBuffer).complete;
  if (!uploaded.nodeId) {
    throw new Error("Mega upload completed without returning a nodeId");
  }

  return { mega_file_id: uploaded.nodeId };
}
