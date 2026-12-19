import { describe, expect, it, vi } from "vitest";

import { ApiError } from "../api/client";
import { MIN_SYNC_INTERVAL_MINUTES } from "../constants";
import { canEnableAutoSync, formatAuthError, formatLastSyncStatus, loginAndStoreExtensionToken, validateIntervalInput } from "../popup/popupHelpers";
import type { AuthState, LastSyncResult } from "../types";

const NOW_MS = Date.parse("2026-04-12T12:00:00.000Z");

const validAuth: AuthState = {
  token: "ext-token-123",
  expiresAt: "2026-05-12T12:00:00.000Z",
  email: "user@example.com",
};

const expiredAuth: AuthState = {
  token: "ext-token-expired",
  expiresAt: "2026-04-12T11:59:59.000Z",
  email: "user@example.com",
};

describe("canEnableAutoSync", () => {
  it("returns false when auth is missing", () => {
    expect(canEnableAutoSync(null, "creator_handle", NOW_MS)).toBe(false);
  });

  it("returns false when auth token is expired", () => {
    expect(canEnableAutoSync(expiredAuth, "creator_handle", NOW_MS)).toBe(false);
  });

  it("returns false when username is empty or invalid", () => {
    expect(canEnableAutoSync(validAuth, "", NOW_MS)).toBe(false);
    expect(canEnableAutoSync(validAuth, "   ", NOW_MS)).toBe(false);
    expect(canEnableAutoSync(validAuth, "bad handle!", NOW_MS)).toBe(false);
  });

  it("returns true for valid auth and username with optional leading @", () => {
    expect(canEnableAutoSync(validAuth, "creator_handle", NOW_MS)).toBe(true);
    expect(canEnableAutoSync(validAuth, "@creator.handle", NOW_MS)).toBe(true);
  });
});

describe("validateIntervalInput", () => {
  it("clamps values below MIN_SYNC_INTERVAL_MINUTES", () => {
    expect(validateIntervalInput("5")).toBe(MIN_SYNC_INTERVAL_MINUTES);
    expect(validateIntervalInput("0")).toBe(MIN_SYNC_INTERVAL_MINUTES);
    expect(validateIntervalInput("-10")).toBe(MIN_SYNC_INTERVAL_MINUTES);
  });

  it("returns MIN_SYNC_INTERVAL_MINUTES for empty or invalid inputs", () => {
    expect(validateIntervalInput("")).toBe(MIN_SYNC_INTERVAL_MINUTES);
    expect(validateIntervalInput("abc")).toBe(MIN_SYNC_INTERVAL_MINUTES);
    expect(validateIntervalInput("NaN")).toBe(MIN_SYNC_INTERVAL_MINUTES);
  });

  it("accepts and rounds valid intervals above the minimum", () => {
    expect(validateIntervalInput("45")).toBe(45);
    expect(validateIntervalInput("120.4")).toBe(120);
  });
});

describe("formatLastSyncStatus", () => {
  const baseResult: Omit<LastSyncResult, "status"> = {
    finishedAt: "2026-04-12T12:00:00.000Z",
    queuedCount: 0,
    deduplicatedCount: 0,
    failedCount: 0,
  };

  it("handles null result", () => {
    expect(formatLastSyncStatus(null)).toBe("No sync has run yet.");
  });

  it("formats completed (ok) with counts", () => {
    expect(
      formatLastSyncStatus({
        ...baseResult,
        status: "ok",
        queuedCount: 4,
        deduplicatedCount: 2,
      }),
    ).toBe("Completed: 4 queued, 2 already saved.");
  });

  it("formats partial completion with failure count", () => {
    expect(
      formatLastSyncStatus({
        ...baseResult,
        status: "partial",
        queuedCount: 2,
        deduplicatedCount: 1,
        failedCount: 3,
      }),
    ).toBe("Completed with errors: 2 queued, 1 already saved, 3 failed.");
  });

  it("formats auth_required, challenge, and unauthorized statuses", () => {
    expect(formatLastSyncStatus({ ...baseResult, status: "auth_required" })).toContain("Instagram login required");
    expect(formatLastSyncStatus({ ...baseResult, status: "challenge" })).toContain("challenge");
    expect(formatLastSyncStatus({ ...baseResult, status: "unauthorized" })).toContain("sign in again");
  });

  it("formats rate_limited with retryAfterSeconds", () => {
    expect(
      formatLastSyncStatus({
        ...baseResult,
        status: "rate_limited",
        retryAfterSeconds: 45,
      }),
    ).toBe("Rate limited. Retry in 45s.");
  });

  it("formats error and idle (skipped) statuses", () => {
    expect(
      formatLastSyncStatus({
        ...baseResult,
        status: "error",
        message: "Network timeout",
      }),
    ).toBe("Network timeout");
    expect(
      formatLastSyncStatus({
        ...baseResult,
        status: "idle",
        message: "Auto-sync skipped",
      }),
    ).toBe("Auto-sync skipped");
  });
});

describe("formatAuthError", () => {
  it("maps config_error, network_error, and 401 errors", () => {
    expect(formatAuthError(new ApiError("missing", { status: null, code: "config_error" }))).toContain("PLASMO_PUBLIC_API_BASE_URL");
    expect(formatAuthError(new ApiError("failed", { status: null, code: "network_error" }))).toContain("Unable to reach");
    expect(formatAuthError(new ApiError("unauthorized", { status: 401, code: "http_error" }))).toBe("Invalid email or password.");
  });
});

describe("loginAndStoreExtensionToken", () => {
  it("chains login, extension token exchange, and persists AuthState with computed expiresAt", async () => {
    const loginMock = vi.fn().mockResolvedValue({
      token: "login-jwt",
      user: { id: "u1", email: "user@example.com" },
    });
    const issueTokenMock = vi.fn().mockResolvedValue({
      token: "ext-jwt",
      expiresIn: 3600,
    });
    const setAuthStateMock = vi.fn().mockResolvedValue(undefined);

    const saved = await loginAndStoreExtensionToken("  user@example.com  ", "secret", {
      login: loginMock,
      issueExtensionToken: issueTokenMock,
      setAuthState: setAuthStateMock,
      now: () => NOW_MS,
    });

    expect(loginMock).toHaveBeenCalledWith("user@example.com", "secret");
    expect(issueTokenMock).toHaveBeenCalledWith("login-jwt");
    expect(saved).toEqual({
      token: "ext-jwt",
      expiresAt: "2026-04-12T13:00:00.000Z",
      email: "user@example.com",
    });
    expect(setAuthStateMock).toHaveBeenCalledWith(saved);
  });

  it("propagates errors without persisting auth state", async () => {
    const err = new ApiError("Invalid credentials", { status: 401, code: "http_error" });
    const loginMock = vi.fn().mockRejectedValue(err);
    const issueTokenMock = vi.fn();
    const setAuthStateMock = vi.fn();

    await expect(
      loginAndStoreExtensionToken("user@example.com", "wrong", {
        login: loginMock,
        issueExtensionToken: issueTokenMock,
        setAuthState: setAuthStateMock,
      }),
    ).rejects.toBe(err);

    expect(issueTokenMock).not.toHaveBeenCalled();
    expect(setAuthStateMock).not.toHaveBeenCalled();
  });
});
