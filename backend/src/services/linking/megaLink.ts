import crypto from "node:crypto";
import { Storage } from "megajs";
import type { DataSource } from "typeorm";

import { OAuthConnectionRepository } from "../../database/repositories/OAuthConnectionRepository.js";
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
  dataSource: DataSource,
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

  const connectionRepo = new OAuthConnectionRepository(dataSource);
  await connectionRepo.upsertConnection({
    id: connectionId,
    userId: input.userId,
    provider: "mega",
    externalId: email,
    encryptedCredentials,
    metadataJson,
  });

  return { userId: input.userId, email, megaFolder };
}
