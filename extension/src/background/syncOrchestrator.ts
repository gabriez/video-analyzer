import { BATCH_SIZE, MAX_BATCHES_PER_RUN, MAX_EMPTY_SCROLLS } from "../constants";
import { isAuthTokenExpired, isSyncLocked, shouldRunAutoSync } from "../storage";
import type {
  AuthState,
  CheckAuthResponse,
  ContentScriptMessage,
  ExtensionConfig,
  LastSyncResult,
  LastSyncStatus,
  ScrapeSavedBatchesResponse,
  SyncState,
} from "../types";
import { buildSavedPostsUrl, sanitizeInstagramUsername } from "../utils/instagram";

export interface TabInfo {
  id: number;
  url?: string;
}

export interface SyncTabAdapter {
  findInstagramTab(): Promise<TabInfo | null>;
  createInactiveTab(url: string): Promise<TabInfo>;
  navigateTab(tabId: number, url: string): Promise<void>;
  closeTab(tabId: number): Promise<void>;
  sendMessage<TResponse>(tabId: number, message: ContentScriptMessage): Promise<TResponse>;
}

export interface SyncOrchestratorDeps {
  getAuthState: () => Promise<AuthState | null>;
  getConfig: () => Promise<ExtensionConfig>;
  getSyncState: () => Promise<SyncState>;
  acquireLock: (nowMs: number) => Promise<boolean>;
  releaseLock: () => Promise<void>;
  saveLastSyncResult: (result: LastSyncResult) => Promise<void>;
  tabs: SyncTabAdapter;
  now?: () => number;
}

function buildResult(
  finishedAtMs: number,
  status: LastSyncStatus,
  overrides: Partial<Omit<LastSyncResult, "status" | "finishedAt">> = {},
): LastSyncResult {
  return {
    status,
    finishedAt: new Date(finishedAtMs).toISOString(),
    queuedCount: overrides.queuedCount ?? 0,
    deduplicatedCount: overrides.deduplicatedCount ?? 0,
    failedCount: overrides.failedCount ?? 0,
    ...(overrides.message !== undefined ? { message: overrides.message } : {}),
    ...(overrides.retryAfterSeconds !== undefined ? { retryAfterSeconds: overrides.retryAfterSeconds } : {}),
  };
}

function mapScrapeResponseToResult(response: ScrapeSavedBatchesResponse, finishedAtMs: number): LastSyncResult {
  let status: LastSyncStatus;
  switch (response.status) {
    case "done":
      status = response.failedCount > 0 ? "partial" : "ok";
      break;
    case "auth_required":
      status = "auth_required";
      break;
    case "challenge":
      status = "challenge";
      break;
    case "rate_limited":
      status = "rate_limited";
      break;
    case "unauthorized":
      status = "unauthorized";
      break;
    case "stopped":
      status = "idle";
      break;
    case "error":
      status = "error";
      break;
  }

  return buildResult(finishedAtMs, status, {
    queuedCount: response.queuedCount,
    deduplicatedCount: response.deduplicatedCount,
    failedCount: response.failedCount,
    message: response.error,
    retryAfterSeconds: response.retryAfterSeconds,
  });
}

/**
 * Executes a single Instagram saved-posts sync cycle using injected storage and tab dependencies.
 */
export async function runSyncCycle(deps: SyncOrchestratorDeps, trigger: "alarm" | "manual"): Promise<LastSyncResult> {
  const getNow = deps.now ?? (() => Date.now());
  const startMs = getNow();

  const [auth, config, syncState] = await Promise.all([deps.getAuthState(), deps.getConfig(), deps.getSyncState()]);

  if (trigger === "alarm") {
    if (!shouldRunAutoSync(config, auth, syncState, startMs)) {
      return buildResult(startMs, "idle", { message: "Auto-sync skipped" });
    }
  } else {
    if (!auth?.token.trim() || isAuthTokenExpired(auth.expiresAt, startMs)) {
      return buildResult(startMs, "unauthorized", { message: "Authentication token is missing or expired" });
    }
    if (isSyncLocked(syncState.syncLockUntil, startMs)) {
      return buildResult(startMs, "idle", { message: "Sync already in progress" });
    }
  }

  let savedUrl: string;
  try {
    const sanitized = sanitizeInstagramUsername(config.instagramUsername);
    savedUrl = buildSavedPostsUrl(sanitized);
  } catch (err) {
    const result = buildResult(getNow(), "error", {
      message: err instanceof Error ? err.message : "Invalid Instagram username",
    });
    await deps.saveLastSyncResult(result);
    return result;
  }

  const lockAcquired = await deps.acquireLock(startMs);
  if (!lockAcquired) {
    return buildResult(startMs, "idle", { message: "Sync already in progress" });
  }

  let createdTabId: number | null = null;
  try {
    const existingTab = await deps.tabs.findInstagramTab();
    let targetTabId: number;

    if (existingTab) {
      targetTabId = existingTab.id;
      if (existingTab.url !== savedUrl) {
        await deps.tabs.navigateTab(targetTabId, savedUrl);
      }
    } else {
      const createdTab = await deps.tabs.createInactiveTab(savedUrl);
      createdTabId = createdTab.id;
      targetTabId = createdTab.id;
    }

    const authCheck = await deps.tabs.sendMessage<CheckAuthResponse>(targetTabId, { type: "CHECK_AUTH" });
    if (!authCheck?.loggedIn) {
      const status: LastSyncStatus = authCheck?.issue === "challenge" ? "challenge" : "auth_required";
      const result = buildResult(getNow(), status, {
        message: status === "challenge" ? "Instagram security challenge detected" : "Instagram login required",
      });
      await deps.saveLastSyncResult(result);
      return result;
    }

    const scrapeResponse = await deps.tabs.sendMessage<ScrapeSavedBatchesResponse>(targetTabId, {
      type: "SCRAPE_SAVED_BATCHES",
      batchSize: BATCH_SIZE,
      maxBatches: MAX_BATCHES_PER_RUN,
      maxEmptyScrolls: MAX_EMPTY_SCROLLS,
    });

    const result = mapScrapeResponseToResult(scrapeResponse, getNow());
    await deps.saveLastSyncResult(result);
    return result;
  } catch (err) {
    const result = buildResult(getNow(), "error", {
      message: err instanceof Error ? err.message : "Sync cycle failed",
    });
    await deps.saveLastSyncResult(result);
    return result;
  } finally {
    if (createdTabId !== null) {
      await deps.tabs.closeTab(createdTabId).catch(() => {});
    }
    await deps.releaseLock();
  }
}
