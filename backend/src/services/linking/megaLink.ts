import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { Storage } from "megajs";

import { encryptSecret } from "../../utils/crypto.js";

export interface MegaStorageLike {
  ready: Promise<unknown>;
  toJSON(): unknown;
}

export type MegaStorageFactory = (options: { email: string; password: string; secondFactorCode?: string }) => MegaStorageLike;

const defaultCreateStorage: MegaStorageFactory = (options) =>
  new Storage({
    email: options.email,
    password: options.password,
    ...(options.secondFactorCode ? { secondFactorCode: options.secondFactorCode } : {}),
  });

export interface LinkMegaAccountInput {
  userId: string;
  email: string;
  password: string;
  secondFactorCode?: string;
  megaFolder?: string;
  encryptionKey: string;
}

/**
 * Performs a one-time Mega login, serializes the session via `storage.toJSON()`,
 * encrypts it with AES-256-GCM, and stores it in `oauth_connections`.
 * Never persists or logs the plaintext password.
 */
export async function linkMegaAccount(
  db: Database.Database,
  input: LinkMegaAccountInput,
  createStorage: MegaStorageFactory = defaultCreateStorage,
): Promise<{ userId: string; email: string; megaFolder: string }> {
  const email = input.email.trim();
  const megaFolder = input.megaFolder?.trim() || "/VideoNotes";

  if (!email || !input.password) {
    throw new Error("Email and password are required to link Mega account");
  }

  const storage = createStorage({
    email,
    password: input.password,
    secondFactorCode: input.secondFactorCode,
  });

  await storage.ready;

  const serializedSession = JSON.stringify(storage.toJSON());
  const encryptedCredentials = encryptSecret(serializedSession, input.encryptionKey);
  const connectionId = crypto.randomUUID();
  const metadataJson = JSON.stringify({ mega_folder: megaFolder });

  db.prepare(
    `INSERT INTO oauth_connections (id, user_id, provider, external_id, encrypted_credentials, metadata_json, updated_at)
     VALUES (?, ?, 'mega', ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id, provider) DO UPDATE SET
       external_id = excluded.external_id,
       encrypted_credentials = excluded.encrypted_credentials,
       metadata_json = excluded.metadata_json,
       updated_at = datetime('now')`,
  ).run(connectionId, input.userId, email, encryptedCredentials, metadataJson);

  return { userId: input.userId, email, megaFolder };
}
