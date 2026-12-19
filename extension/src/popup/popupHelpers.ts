import { ApiError, issueExtensionToken, login } from "../api/client";
import { MIN_SYNC_INTERVAL_MINUTES } from "../constants";
import { isAuthTokenExpired, setAuthState } from "../storage";
import type { AuthState, ExtensionTokenResponse, LastSyncResult, LoginResponse } from "../types";
import { sanitizeInstagramUsername } from "../utils/instagram";

export interface LoginFlowDeps {
  login: (email: string, password: string) => Promise<LoginResponse>;
  issueExtensionToken: (loginJwt: string) => Promise<ExtensionTokenResponse>;
  setAuthState: (auth: AuthState) => Promise<void>;
  now?: () => number;
}

/**
 * Returns a sanitized Instagram username, or null when empty or invalid.
 */
export function trySanitizeUsername(raw: string): string | null {
  try {
    return sanitizeInstagramUsername(raw);
  } catch {
    return null;
  }
}

/**
 * Determines whether auto-sync can be enabled based on a valid auth token and Instagram username.
 */
export function canEnableAutoSync(auth: AuthState | null, username: string, nowMs: number = Date.now()): boolean {
  if (!auth?.token.trim() || isAuthTokenExpired(auth.expiresAt, nowMs)) {
    return false;
  }
  return trySanitizeUsername(username) !== null;
}

/**
 * Parses and clamps a raw interval input string to at least MIN_SYNC_INTERVAL_MINUTES.
 */
export function validateIntervalInput(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) {
    return MIN_SYNC_INTERVAL_MINUTES;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return MIN_SYNC_INTERVAL_MINUTES;
  }
  return Math.max(MIN_SYNC_INTERVAL_MINUTES, Math.round(parsed));
}

/**
 * Formats a persisted sync timestamp for display in local time.
 */
export function formatSyncTimestamp(iso: string | null): string {
  if (!iso) {
    return "Never";
  }
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) {
    return "Never";
  }
  return new Date(parsed).toLocaleString();
}

/**
 * Formats the latest sync result into a concise, human-readable status message.
 */
export function formatLastSyncStatus(result: LastSyncResult | null): string {
  if (!result) {
    return "No sync has run yet.";
  }

  switch (result.status) {
    case "ok":
      return `Completed: ${result.queuedCount} queued, ${result.deduplicatedCount} already saved.`;
    case "partial":
      return `Completed with errors: ${result.queuedCount} queued, ${result.deduplicatedCount} already saved, ${result.failedCount} failed.`;
    case "auth_required":
      return result.message || "Instagram login required. Sign in to Instagram in Chrome and retry.";
    case "challenge":
      return result.message || "Instagram security challenge detected. Open Instagram in Chrome to resolve it.";
    case "unauthorized":
      return result.message || "Session expired. Please sign in again.";
    case "rate_limited":
      if (typeof result.retryAfterSeconds === "number" && Number.isFinite(result.retryAfterSeconds)) {
        return `Rate limited. Retry in ${result.retryAfterSeconds}s.`;
      }
      return result.message || "Rate limited. Please wait before retrying.";
    case "idle":
      return result.message || "Sync skipped.";
    case "error":
      return result.message || "Sync failed due to an unexpected error.";
  }
}

/**
 * Maps login/network errors into clear inline popup messages.
 */
export function formatAuthError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "config_error") {
      return "Extension backend URL is not configured. Rebuild with PLASMO_PUBLIC_API_BASE_URL.";
    }
    if (err.code === "network_error") {
      return "Unable to reach the Video Analyzer backend. Check your connection and try again.";
    }
    if (err.status === 401) {
      return "Invalid email or password.";
    }
    return err.message;
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return "Sign in failed. Please try again.";
}

const defaultLoginDeps: LoginFlowDeps = {
  login,
  issueExtensionToken,
  setAuthState: (auth) => setAuthState(auth),
};

/**
 * Signs in with email/password, exchanges for a long-lived extension token, and persists AuthState.
 */
export async function loginAndStoreExtensionToken(email: string, password: string, deps: LoginFlowDeps = defaultLoginDeps): Promise<AuthState> {
  const trimmedEmail = email.trim();
  const loginRes = await deps.login(trimmedEmail, password);
  const tokenRes = await deps.issueExtensionToken(loginRes.token);
  const nowMs = (deps.now ?? (() => Date.now()))();
  const expiresAt = new Date(nowMs + tokenRes.expiresIn * 1000).toISOString();

  const authState: AuthState = {
    token: tokenRes.token,
    expiresAt,
    email: loginRes.user.email || trimmedEmail,
  };

  await deps.setAuthState(authState);
  return authState;
}
