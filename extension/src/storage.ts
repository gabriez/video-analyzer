import { Storage } from "@plasmohq/storage";

import { DEFAULT_SYNC_INTERVAL_MINUTES, MIN_SYNC_INTERVAL_MINUTES, SYNC_LOCK_TTL_MS } from "./constants";
import type { AuthState, ExtensionConfig, LastSyncResult, SyncState } from "./types";
import { sanitizeInstagramUsername } from "./utils/instagram";

export const STORAGE_KEYS = {
  authState: "authState",
  extensionConfig: "extensionConfig",
  syncState: "syncState",
} as const;

export const DEFAULT_EXTENSION_CONFIG: ExtensionConfig = {
  instagramUsername: "",
  autoSyncEnabled: false,
  syncIntervalMinutes: DEFAULT_SYNC_INTERVAL_MINUTES,
};

export const DEFAULT_SYNC_STATE: SyncState = {
  lastSyncAt: null,
  syncLockUntil: null,
  lastSyncResult: null,
};

export interface StorageLike {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<unknown>;
  remove(key: string): Promise<unknown>;
}

let defaultStorageInstance: Storage | null = null;

function getDefaultStorage(): StorageLike {
  if (!defaultStorageInstance) {
    defaultStorageInstance = new Storage({ area: "local" });
  }
  return defaultStorageInstance;
}

/**
 * Enforces a minimum sync interval in minutes. Falls back to the default interval for non-finite values.
 */
export function clampSyncIntervalMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) {
    return DEFAULT_SYNC_INTERVAL_MINUTES;
  }
  return Math.max(MIN_SYNC_INTERVAL_MINUTES, Math.round(minutes));
}

/**
 * Returns true if the auth token expiration timestamp is invalid or already elapsed.
 */
export function isAuthTokenExpired(expiresAt: string, nowMs: number): boolean {
  const expiresMs = Date.parse(expiresAt);
  if (Number.isNaN(expiresMs)) {
    return true;
  }
  return expiresMs <= nowMs;
}

/**
 * Returns true if the persisted sync lock timestamp is still in the future.
 */
export function isSyncLocked(lockUntil: string | null, nowMs: number): boolean {
  if (!lockUntil) {
    return false;
  }
  const lockMs = Date.parse(lockUntil);
  if (Number.isNaN(lockMs)) {
    return false;
  }
  return lockMs > nowMs;
}

function hasValidInstagramUsername(username: string): boolean {
  try {
    sanitizeInstagramUsername(username);
    return true;
  } catch {
    return false;
  }
}

/**
 * Determines whether a periodic alarm-triggered sync cycle is allowed to run right now.
 */
export function shouldRunAutoSync(config: ExtensionConfig, auth: AuthState | null, state: SyncState, nowMs: number): boolean {
  if (!config.autoSyncEnabled) {
    return false;
  }
  if (!auth?.token.trim() || isAuthTokenExpired(auth.expiresAt, nowMs)) {
    return false;
  }
  if (!hasValidInstagramUsername(config.instagramUsername)) {
    return false;
  }
  if (isSyncLocked(state.syncLockUntil, nowMs)) {
    return false;
  }
  if (!state.lastSyncAt) {
    return true;
  }

  const lastSyncMs = Date.parse(state.lastSyncAt);
  if (Number.isNaN(lastSyncMs)) {
    return true;
  }

  const intervalMs = clampSyncIntervalMinutes(config.syncIntervalMinutes) * 60_000;
  return nowMs - lastSyncMs >= intervalMs;
}

export async function getAuthState(store: StorageLike = getDefaultStorage()): Promise<AuthState | null> {
  const stored = await store.get<AuthState | null>(STORAGE_KEYS.authState);
  return stored ?? null;
}

export async function setAuthState(auth: AuthState, store: StorageLike = getDefaultStorage()): Promise<void> {
  await store.set(STORAGE_KEYS.authState, auth);
}

export async function clearAuthState(store: StorageLike = getDefaultStorage()): Promise<void> {
  await store.remove(STORAGE_KEYS.authState);
}

export async function getExtensionConfig(store: StorageLike = getDefaultStorage()): Promise<ExtensionConfig> {
  const stored = await store.get<Partial<ExtensionConfig>>(STORAGE_KEYS.extensionConfig);
  return {
    instagramUsername: typeof stored?.instagramUsername === "string" ? stored.instagramUsername : DEFAULT_EXTENSION_CONFIG.instagramUsername,
    autoSyncEnabled: Boolean(stored?.autoSyncEnabled),
    syncIntervalMinutes: clampSyncIntervalMinutes(stored?.syncIntervalMinutes ?? DEFAULT_SYNC_INTERVAL_MINUTES),
  };
}

export async function setExtensionConfig(patch: Partial<ExtensionConfig>, store: StorageLike = getDefaultStorage()): Promise<ExtensionConfig> {
  const current = await getExtensionConfig(store);
  const rawUsername = typeof patch.instagramUsername === "string" ? patch.instagramUsername.trim() : current.instagramUsername;
  const next: ExtensionConfig = {
    instagramUsername: rawUsername,
    autoSyncEnabled: typeof patch.autoSyncEnabled === "boolean" ? patch.autoSyncEnabled : current.autoSyncEnabled,
    syncIntervalMinutes: clampSyncIntervalMinutes(patch.syncIntervalMinutes ?? current.syncIntervalMinutes),
  };
  await store.set(STORAGE_KEYS.extensionConfig, next);
  return next;
}

export async function getSyncState(store: StorageLike = getDefaultStorage()): Promise<SyncState> {
  const stored = await store.get<Partial<SyncState>>(STORAGE_KEYS.syncState);
  return {
    lastSyncAt: typeof stored?.lastSyncAt === "string" ? stored.lastSyncAt : null,
    syncLockUntil: typeof stored?.syncLockUntil === "string" ? stored.syncLockUntil : null,
    lastSyncResult: stored?.lastSyncResult ?? null,
  };
}

export async function acquireSyncLock(nowMs: number, ttlMs: number = SYNC_LOCK_TTL_MS, store: StorageLike = getDefaultStorage()): Promise<boolean> {
  const state = await getSyncState(store);
  if (isSyncLocked(state.syncLockUntil, nowMs)) {
    return false;
  }

  const nextState: SyncState = {
    ...state,
    syncLockUntil: new Date(nowMs + ttlMs).toISOString(),
  };
  await store.set(STORAGE_KEYS.syncState, nextState);
  return true;
}

export async function releaseSyncLock(store: StorageLike = getDefaultStorage()): Promise<void> {
  const state = await getSyncState(store);
  const nextState: SyncState = {
    ...state,
    syncLockUntil: null,
  };
  await store.set(STORAGE_KEYS.syncState, nextState);
}

export async function saveLastSyncResult(result: LastSyncResult, store: StorageLike = getDefaultStorage()): Promise<void> {
  const state = await getSyncState(store);
  const nextState: SyncState = {
    ...state,
    lastSyncAt: result.finishedAt,
    lastSyncResult: result,
  };
  await store.set(STORAGE_KEYS.syncState, nextState);
}
