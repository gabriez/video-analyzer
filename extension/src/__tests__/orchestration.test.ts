import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../api/client";
import { handleIngestScrapedBatch } from "../background/index";
import { runSyncCycle, type SyncOrchestratorDeps, type SyncTabAdapter } from "../background/syncOrchestrator";
import { DEFAULT_SYNC_INTERVAL_MINUTES, MIN_SYNC_INTERVAL_MINUTES, SYNC_LOCK_TTL_MS } from "../constants";
import {
  acquireSyncLock,
  clampSyncIntervalMinutes,
  isSyncLocked,
  releaseSyncLock,
  type StorageLike,
  saveLastSyncResult,
  shouldRunAutoSync,
} from "../storage";
import type { AuthState, BatchIngestResponse, ExtensionConfig, LastSyncResult, ScrapeSavedBatchesResponse, SyncState } from "../types";

const BASE_NOW_MS = Date.parse("2026-12-19T12:00:00.000Z");

function createMemoryStorage(): StorageLike {
  const data = new Map<string, unknown>();
  return {
    async get<T>(key: string): Promise<T | undefined> {
      return data.get(key) as T | undefined;
    },
    async set(key: string, value: unknown): Promise<void> {
      data.set(key, value);
    },
    async remove(key: string): Promise<void> {
      data.delete(key);
    },
  };
}

function makeAuth(overrides: Partial<AuthState> = {}): AuthState {
  return {
    token: "ext-token-123",
    expiresAt: new Date(BASE_NOW_MS + 3_600_000).toISOString(),
    email: "user@example.com",
    ...overrides,
  };
}

function makeConfig(overrides: Partial<ExtensionConfig> = {}): ExtensionConfig {
  return {
    instagramUsername: "testuser",
    autoSyncEnabled: true,
    syncIntervalMinutes: 60,
    ...overrides,
  };
}

function makeSyncState(overrides: Partial<SyncState> = {}): SyncState {
  return {
    lastSyncAt: null,
    syncLockUntil: null,
    lastSyncResult: null,
    ...overrides,
  };
}

function makeScrapeResponse(overrides: Partial<ScrapeSavedBatchesResponse> = {}): ScrapeSavedBatchesResponse {
  return {
    status: "done",
    stopReason: "all_deduplicated",
    batchesSent: 1,
    urlsSubmitted: 6,
    queuedCount: 2,
    deduplicatedCount: 4,
    failedCount: 0,
    ...overrides,
  };
}

function createDeps(
  overrides: { auth?: AuthState | null; config?: ExtensionConfig; syncState?: SyncState; tabs?: Partial<SyncTabAdapter>; nowMs?: number } = {},
) {
  let state: SyncState = overrides.syncState ?? makeSyncState();
  const savedResults: LastSyncResult[] = [];
  const acquireLock = vi.fn(async (nowMs: number) => {
    if (isSyncLocked(state.syncLockUntil, nowMs)) {
      return false;
    }
    state = { ...state, syncLockUntil: new Date(nowMs + SYNC_LOCK_TTL_MS).toISOString() };
    return true;
  });
  const releaseLock = vi.fn(async () => {
    state = { ...state, syncLockUntil: null };
  });
  const saveResult = vi.fn(async (result: LastSyncResult) => {
    savedResults.push(result);
    state = { ...state, lastSyncAt: result.finishedAt, lastSyncResult: result };
  });

  const tabs: SyncTabAdapter = {
    findInstagramTab: vi.fn(async () => null),
    createInactiveTab: vi.fn(async (url: string) => ({ id: 42, url })),
    navigateTab: vi.fn(async () => {}),
    closeTab: vi.fn(async () => {}),
    sendMessage: vi.fn(async (_tabId, msg) => {
      if (msg.type === "CHECK_AUTH") {
        return { loggedIn: true, issue: null };
      }
      return makeScrapeResponse();
    }) as SyncTabAdapter["sendMessage"],
    ...overrides.tabs,
  };

  const deps: SyncOrchestratorDeps = {
    getAuthState: async () => (overrides.auth === undefined ? makeAuth() : overrides.auth),
    getConfig: async () => overrides.config ?? makeConfig(),
    getSyncState: async () => state,
    acquireLock,
    releaseLock,
    saveLastSyncResult: saveResult,
    tabs,
    now: () => overrides.nowMs ?? BASE_NOW_MS,
  };

  return {
    deps,
    tabs,
    acquireLock,
    releaseLock,
    saveResult,
    savedResults,
    getState: () => state,
  };
}

describe("storage pure helpers", () => {
  it("clamps syncIntervalMinutes properly", () => {
    expect(clampSyncIntervalMinutes(5)).toBe(MIN_SYNC_INTERVAL_MINUTES);
    expect(clampSyncIntervalMinutes(MIN_SYNC_INTERVAL_MINUTES)).toBe(MIN_SYNC_INTERVAL_MINUTES);
    expect(clampSyncIntervalMinutes(90)).toBe(90);
    expect(clampSyncIntervalMinutes(Number.NaN)).toBe(DEFAULT_SYNC_INTERVAL_MINUTES);
  });

  it("evaluates isSyncLocked for null, expired, and active locks", () => {
    expect(isSyncLocked(null, BASE_NOW_MS)).toBe(false);
    expect(isSyncLocked(new Date(BASE_NOW_MS - 1_000).toISOString(), BASE_NOW_MS)).toBe(false);
    expect(isSyncLocked(new Date(BASE_NOW_MS).toISOString(), BASE_NOW_MS)).toBe(false);
    expect(isSyncLocked(new Date(BASE_NOW_MS + 60_000).toISOString(), BASE_NOW_MS)).toBe(true);
  });

  it("evaluates shouldRunAutoSync across all gate conditions", () => {
    const config = makeConfig({ syncIntervalMinutes: 60 });
    const auth = makeAuth();
    const state = makeSyncState();

    expect(shouldRunAutoSync(config, null, state, BASE_NOW_MS)).toBe(false);
    expect(shouldRunAutoSync(config, makeAuth({ expiresAt: new Date(BASE_NOW_MS - 1).toISOString() }), state, BASE_NOW_MS)).toBe(false);
    expect(shouldRunAutoSync(makeConfig({ instagramUsername: "   " }), auth, state, BASE_NOW_MS)).toBe(false);
    expect(shouldRunAutoSync(makeConfig({ autoSyncEnabled: false }), auth, state, BASE_NOW_MS)).toBe(false);
    expect(shouldRunAutoSync(config, auth, makeSyncState({ syncLockUntil: new Date(BASE_NOW_MS + 10_000).toISOString() }), BASE_NOW_MS)).toBe(false);
    expect(shouldRunAutoSync(config, auth, makeSyncState({ lastSyncAt: new Date(BASE_NOW_MS - 59 * 60_000).toISOString() }), BASE_NOW_MS)).toBe(
      false,
    );
    expect(shouldRunAutoSync(config, auth, makeSyncState({ lastSyncAt: new Date(BASE_NOW_MS - 60 * 60_000).toISOString() }), BASE_NOW_MS)).toBe(true);
    expect(shouldRunAutoSync(config, auth, makeSyncState({ lastSyncAt: null }), BASE_NOW_MS)).toBe(true);
  });

  it("acquires, releases lock, and saves last sync result in storage", async () => {
    const store = createMemoryStorage();
    expect(await acquireSyncLock(BASE_NOW_MS, 60_000, store)).toBe(true);
    expect(await acquireSyncLock(BASE_NOW_MS + 5_000, 60_000, store)).toBe(false);

    const result: LastSyncResult = {
      status: "ok",
      finishedAt: new Date(BASE_NOW_MS + 10_000).toISOString(),
      queuedCount: 1,
      deduplicatedCount: 2,
      failedCount: 0,
    };
    await saveLastSyncResult(result, store);
    await releaseSyncLock(store);
    expect(await acquireSyncLock(BASE_NOW_MS + 10_000, 60_000, store)).toBe(true);
  });
});

describe("runSyncCycle", () => {
  it("skips when locked without opening a tab", async () => {
    const ctx = createDeps({
      syncState: makeSyncState({ syncLockUntil: new Date(BASE_NOW_MS + 60_000).toISOString() }),
    });

    const result = await runSyncCycle(ctx.deps, "manual");
    expect(result.status).toBe("idle");
    expect(ctx.tabs.findInstagramTab).not.toHaveBeenCalled();
    expect(ctx.tabs.createInactiveTab).not.toHaveBeenCalled();
    expect(ctx.acquireLock).not.toHaveBeenCalled();
  });

  it("skips alarm trigger when interval has not elapsed, but allows manual trigger", async () => {
    const recentSync = new Date(BASE_NOW_MS - 10 * 60_000).toISOString();
    const ctx = createDeps({
      config: makeConfig({ syncIntervalMinutes: 60 }),
      syncState: makeSyncState({ lastSyncAt: recentSync }),
    });

    const alarmResult = await runSyncCycle(ctx.deps, "alarm");
    expect(alarmResult.status).toBe("idle");
    expect(ctx.tabs.createInactiveTab).not.toHaveBeenCalled();

    const manualResult = await runSyncCycle(ctx.deps, "manual");
    expect(manualResult.status).toBe("ok");
    expect(manualResult.queuedCount).toBe(2);
    expect(manualResult.deduplicatedCount).toBe(4);
    expect(ctx.tabs.createInactiveTab).toHaveBeenCalledOnce();
  });

  it("reuses an existing Instagram tab and does not close it", async () => {
    const savedUrl = "https://www.instagram.com/testuser/saved/all-posts/";
    const ctx = createDeps({
      tabs: {
        findInstagramTab: vi.fn(async () => ({ id: 7, url: "https://www.instagram.com/" })),
      },
    });

    const result = await runSyncCycle(ctx.deps, "manual");
    expect(result.status).toBe("ok");
    expect(ctx.tabs.navigateTab).toHaveBeenCalledWith(7, savedUrl);
    expect(ctx.tabs.createInactiveTab).not.toHaveBeenCalled();
    expect(ctx.tabs.closeTab).not.toHaveBeenCalled();
    expect(ctx.releaseLock).toHaveBeenCalledOnce();
  });

  it("creates an inactive tab and closes it in finally even when scraping throws", async () => {
    const ctx = createDeps({
      tabs: {
        sendMessage: vi.fn(async (_tabId, msg) => {
          if (msg.type === "CHECK_AUTH") {
            return { loggedIn: true, issue: null };
          }
          throw new Error("tab disconnected");
        }) as SyncTabAdapter["sendMessage"],
      },
    });

    const result = await runSyncCycle(ctx.deps, "manual");
    expect(result.status).toBe("error");
    expect(result.message).toBe("tab disconnected");
    expect(ctx.tabs.createInactiveTab).toHaveBeenCalledWith("https://www.instagram.com/testuser/saved/all-posts/");
    expect(ctx.tabs.closeTab).toHaveBeenCalledWith(42);
    expect(ctx.releaseLock).toHaveBeenCalledOnce();
    expect(ctx.getState().syncLockUntil).toBeNull();
  });

  it("stops cleanly on login_required and challenge responses", async () => {
    const loginCtx = createDeps({
      tabs: {
        sendMessage: vi.fn(async () => ({ loggedIn: false, issue: "login_required" })) as SyncTabAdapter["sendMessage"],
      },
    });
    const loginResult = await runSyncCycle(loginCtx.deps, "manual");
    expect(loginResult.status).toBe("auth_required");
    expect(loginCtx.tabs.closeTab).toHaveBeenCalledWith(42);
    expect(loginCtx.releaseLock).toHaveBeenCalledOnce();

    const challengeCtx = createDeps({
      tabs: {
        sendMessage: vi.fn(async () => ({ loggedIn: false, issue: "challenge" })) as SyncTabAdapter["sendMessage"],
      },
    });
    const challengeResult = await runSyncCycle(challengeCtx.deps, "manual");
    expect(challengeResult.status).toBe("challenge");
    expect(challengeCtx.tabs.closeTab).toHaveBeenCalledWith(42);
    expect(challengeCtx.releaseLock).toHaveBeenCalledOnce();
  });

  it("propagates 401 unauthorized and 429 rate_limited with retryAfterSeconds and releases lock", async () => {
    const unauthCtx = createDeps({
      tabs: {
        sendMessage: vi.fn(async (_tabId, msg) => {
          if (msg.type === "CHECK_AUTH") return { loggedIn: true, issue: null };
          return makeScrapeResponse({
            status: "unauthorized",
            stopReason: "unauthorized",
            error: "Token expired",
          });
        }) as SyncTabAdapter["sendMessage"],
      },
    });
    const unauthResult = await runSyncCycle(unauthCtx.deps, "manual");
    expect(unauthResult.status).toBe("unauthorized");
    expect(unauthResult.message).toBe("Token expired");
    expect(unauthCtx.releaseLock).toHaveBeenCalledOnce();

    const rateCtx = createDeps({
      tabs: {
        sendMessage: vi.fn(async (_tabId, msg) => {
          if (msg.type === "CHECK_AUTH") return { loggedIn: true, issue: null };
          return makeScrapeResponse({
            status: "rate_limited",
            stopReason: "rate_limited",
            error: "Too many requests",
            retryAfterSeconds: 120,
          });
        }) as SyncTabAdapter["sendMessage"],
      },
    });
    const rateResult = await runSyncCycle(rateCtx.deps, "manual");
    expect(rateResult.status).toBe("rate_limited");
    expect(rateResult.retryAfterSeconds).toBe(120);
    expect(rateResult.message).toBe("Too many requests");
    expect(rateCtx.releaseLock).toHaveBeenCalledOnce();
  });
});

describe("handleIngestScrapedBatch", () => {
  const sampleResponse = (allDeduplicated: boolean): BatchIngestResponse => ({
    results: [],
    queuedCount: allDeduplicated ? 0 : 1,
    deduplicatedCount: allDeduplicated ? 1 : 0,
    failedCount: 0,
    allDeduplicated,
  });

  it("sets stop=true when allDeduplicated is true", async () => {
    const res = await handleIngestScrapedBatch(["https://www.instagram.com/p/ABC/"], {
      getAuthState: async () => makeAuth(),
      ingestBatch: async () => sampleResponse(true),
    });
    expect(res.ok).toBe(true);
    expect(res.stop).toBe(true);
    expect(res.response?.allDeduplicated).toBe(true);
  });

  it("sets stop=false when allDeduplicated is false", async () => {
    const res = await handleIngestScrapedBatch(["https://www.instagram.com/p/DEF/"], {
      getAuthState: async () => makeAuth(),
      ingestBatch: async () => sampleResponse(false),
    });
    expect(res.ok).toBe(true);
    expect(res.stop).toBe(false);
    expect(res.response?.allDeduplicated).toBe(false);
  });

  it("returns stop=true with status and retryAfterSeconds on 401 and 429 errors", async () => {
    const unauth = await handleIngestScrapedBatch(["https://www.instagram.com/p/ABC/"], {
      getAuthState: async () => makeAuth(),
      ingestBatch: async () => {
        throw new ApiError("Unauthorized", { status: 401, code: "http_error" });
      },
    });
    expect(unauth).toEqual({
      ok: false,
      stop: true,
      errorStatus: 401,
      error: "Unauthorized",
      retryAfterSeconds: undefined,
    });

    const rateLimited = await handleIngestScrapedBatch(["https://www.instagram.com/p/ABC/"], {
      getAuthState: async () => makeAuth(),
      ingestBatch: async () => {
        throw new ApiError("Rate limited", { status: 429, code: "http_error", retryAfterSeconds: 90 });
      },
    });
    expect(rateLimited).toEqual({
      ok: false,
      stop: true,
      errorStatus: 429,
      error: "Rate limited",
      retryAfterSeconds: 90,
    });
  });
});
