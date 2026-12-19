import { ApiError, ingestBatch } from "../api/client";
import { SYNC_ALARM_NAME } from "../constants";
import {
  acquireSyncLock,
  clampSyncIntervalMinutes,
  clearAuthState,
  getAuthState,
  getExtensionConfig,
  getSyncState,
  releaseSyncLock,
  saveLastSyncResult,
  setExtensionConfig,
} from "../storage";
import type {
  AuthState,
  BackgroundMessage,
  BatchIngestResponse,
  ClearAuthResponse,
  ContentScriptMessage,
  ExtensionConfig,
  GetStatusResponse,
  IngestScrapedBatchResponse,
  UpdateConfigResponse,
} from "../types";
import { runSyncCycle, type SyncOrchestratorDeps, type SyncTabAdapter, type TabInfo } from "./syncOrchestrator";

export { SYNC_ALARM_NAME };

const TAB_LOAD_TIMEOUT_MS = 30_000;

function waitForTabComplete(tabId: number, timeoutMs: number = TAB_LOAD_TIMEOUT_MS): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
    };

    const onUpdated = (updatedTabId: number, changeInfo: { status?: string }) => {
      if (updatedTabId === tabId && changeInfo.status === "complete" && !settled) {
        settled = true;
        cleanup();
        resolve();
      }
    };

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(new Error(`Timed out waiting for tab ${tabId} to finish loading`));
      }
    }, timeoutMs);

    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

function createChromeTabAdapter(): SyncTabAdapter {
  return {
    async findInstagramTab(): Promise<TabInfo | null> {
      const tabs = await chrome.tabs.query({ url: "https://www.instagram.com/*" });
      const match = tabs.find((tab): tab is chrome.tabs.Tab & { id: number } => typeof tab.id === "number");
      return match ? { id: match.id, url: match.url } : null;
    },

    async createInactiveTab(url: string): Promise<TabInfo> {
      const created = await chrome.tabs.create({ url, active: false });
      if (typeof created.id !== "number") {
        throw new Error("Created Instagram tab is missing an ID");
      }
      if (created.status !== "complete") {
        await waitForTabComplete(created.id);
      }
      return { id: created.id, url: created.url ?? url };
    },

    async navigateTab(tabId: number, url: string): Promise<void> {
      await chrome.tabs.update(tabId, { url });
      await waitForTabComplete(tabId);
    },

    async closeTab(tabId: number): Promise<void> {
      await chrome.tabs.remove(tabId);
    },

    async sendMessage<TResponse>(tabId: number, message: ContentScriptMessage): Promise<TResponse> {
      return (await chrome.tabs.sendMessage(tabId, message)) as TResponse;
    },
  };
}

function createOrchestratorDeps(): SyncOrchestratorDeps {
  return {
    getAuthState: () => getAuthState(),
    getConfig: () => getExtensionConfig(),
    getSyncState: () => getSyncState(),
    acquireLock: (nowMs) => acquireSyncLock(nowMs),
    releaseLock: () => releaseSyncLock(),
    saveLastSyncResult: (result) => saveLastSyncResult(result),
    tabs: createChromeTabAdapter(),
  };
}

export interface IngestBatchHandlerDeps {
  getAuthState: () => Promise<AuthState | null>;
  ingestBatch: (authToken: string, urls: string[]) => Promise<BatchIngestResponse>;
}

/**
 * Handles batch ingestion requests from the Instagram content script.
 */
export async function handleIngestScrapedBatch(
  urls: string[],
  deps: IngestBatchHandlerDeps = { getAuthState: () => getAuthState(), ingestBatch },
): Promise<IngestScrapedBatchResponse> {
  const auth = await deps.getAuthState();
  if (!auth?.token.trim()) {
    return {
      ok: false,
      stop: true,
      errorStatus: 401,
      error: "Not authenticated",
    };
  }

  try {
    const response = await deps.ingestBatch(auth.token, urls);
    return {
      ok: true,
      stop: Boolean(response.allDeduplicated),
      response,
    };
  } catch (err) {
    if (err instanceof ApiError) {
      return {
        ok: false,
        stop: true,
        errorStatus: err.status ?? undefined,
        error: err.message,
        retryAfterSeconds: err.retryAfterSeconds,
      };
    }
    return {
      ok: false,
      stop: true,
      error: err instanceof Error ? err.message : "Batch ingest failed",
    };
  }
}

async function syncAlarmWithConfig(config: ExtensionConfig): Promise<void> {
  if (config.autoSyncEnabled) {
    await chrome.alarms.create(SYNC_ALARM_NAME, {
      periodInMinutes: clampSyncIntervalMinutes(config.syncIntervalMinutes),
    });
  } else {
    await chrome.alarms.clear(SYNC_ALARM_NAME);
  }
}

async function ensureAlarmFromStorage(): Promise<void> {
  const config = await getExtensionConfig();
  await syncAlarmWithConfig(config);
}

async function handleBackgroundMessage(message: BackgroundMessage): Promise<unknown> {
  switch (message.type) {
    case "INGEST_SCRAPED_BATCH":
      return handleIngestScrapedBatch(message.urls);

    case "SYNC_NOW":
      return runSyncCycle(createOrchestratorDeps(), "manual");

    case "GET_STATUS": {
      const [auth, config, syncState] = await Promise.all([getAuthState(), getExtensionConfig(), getSyncState()]);
      const status: GetStatusResponse = { auth, config, syncState };
      return status;
    }

    case "UPDATE_CONFIG": {
      const config = await setExtensionConfig(message.config);
      await syncAlarmWithConfig(config);
      const reply: UpdateConfigResponse = { ok: true, config };
      return reply;
    }

    case "CLEAR_AUTH": {
      await clearAuthState();
      const config = await setExtensionConfig({ autoSyncEnabled: false });
      await syncAlarmWithConfig(config);
      const reply: ClearAuthResponse = { ok: true };
      return reply;
    }
  }
}

if (typeof chrome !== "undefined" && chrome.runtime) {
  chrome.runtime.onInstalled.addListener(() => {
    void ensureAlarmFromStorage();
  });

  chrome.runtime.onStartup.addListener(() => {
    void ensureAlarmFromStorage();
  });

  chrome.alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name === SYNC_ALARM_NAME) {
      void runSyncCycle(createOrchestratorDeps(), "alarm");
    }
  });

  chrome.runtime.onMessage.addListener((rawMessage: unknown, _sender, sendResponse) => {
    if (typeof rawMessage !== "object" || rawMessage === null || !("type" in rawMessage)) {
      return false;
    }

    const message = rawMessage as BackgroundMessage;
    if (
      message.type !== "INGEST_SCRAPED_BATCH" &&
      message.type !== "SYNC_NOW" &&
      message.type !== "GET_STATUS" &&
      message.type !== "UPDATE_CONFIG" &&
      message.type !== "CLEAR_AUTH"
    ) {
      return false;
    }

    void handleBackgroundMessage(message)
      .then((response) => sendResponse(response))
      .catch((err) => {
        sendResponse({
          ok: false,
          stop: true,
          error: err instanceof Error ? err.message : "Unhandled background worker error",
        });
      });

    return true;
  });
}
