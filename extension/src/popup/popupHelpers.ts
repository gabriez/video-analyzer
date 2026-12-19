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
    return "Nunca";
  }
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) {
    return "Nunca";
  }
  return new Date(parsed).toLocaleString();
}

/**
 * Formats the latest sync result into a concise, human-readable status message in neutral Spanish.
 */
export function formatLastSyncStatus(result: LastSyncResult | null): string {
  if (!result) {
    return "Aún no se ha ejecutado ninguna sincronización.";
  }

  switch (result.status) {
    case "ok":
      return `Completado: ${result.queuedCount} en cola, ${result.deduplicatedCount} ya guardados.`;
    case "partial":
      return `Completado con errores: ${result.queuedCount} en cola, ${result.deduplicatedCount} ya guardados, ${result.failedCount} fallidos.`;
    case "auth_required":
      return result.message || "Se requiere iniciar sesión en Instagram. Inicia sesión en Chrome y vuelve a intentarlo.";
    case "challenge":
      return result.message || "Instagram solicitó una verificación de seguridad. Ábrelo en Chrome para resolverla.";
    case "unauthorized":
      return result.message || "Sesión expirada. Vuelve a iniciar sesión.";
    case "rate_limited":
      if (typeof result.retryAfterSeconds === "number" && Number.isFinite(result.retryAfterSeconds)) {
        return `Límite de solicitudes alcanzado. Reintenta en ${result.retryAfterSeconds}s.`;
      }
      return result.message || "Límite de solicitudes alcanzado. Espera antes de reintentar.";
    case "idle":
      return result.message || "Sincronización omitida.";
    case "error":
      return result.message || "La sincronización falló por un error inesperado.";
  }
}

/**
 * Maps login/network errors into clear inline popup messages in neutral Spanish.
 */
export function formatAuthError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "config_error") {
      return "La URL del servidor no está configurada. Recompila con PLASMO_PUBLIC_API_BASE_URL.";
    }
    if (err.code === "network_error") {
      return "No se pudo conectar con el servidor de Dorothy Bot. Revisa tu conexión e inténtalo de nuevo.";
    }
    if (err.status === 401) {
      return "Correo electrónico o contraseña incorrectos.";
    }
    return err.message;
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return "No se pudo iniciar sesión. Inténtalo de nuevo.";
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
