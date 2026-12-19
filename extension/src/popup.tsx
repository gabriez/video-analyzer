import { type FormEvent, useCallback, useEffect, useState } from "react";

import { MIN_SYNC_INTERVAL_MINUTES } from "./constants";
import {
  canEnableAutoSync,
  formatAuthError,
  formatLastSyncStatus,
  formatSyncTimestamp,
  loginAndStoreExtensionToken,
  trySanitizeUsername,
  validateIntervalInput,
} from "./popup/popupHelpers";
import type {
  AuthState,
  BackgroundMessage,
  ClearAuthResponse,
  ExtensionConfig,
  GetStatusResponse,
  LastSyncResult,
  SyncState,
  UpdateConfigResponse,
} from "./types";
import "./popup/styles.css";

async function sendBackgroundMessage<TResponse>(message: BackgroundMessage): Promise<TResponse> {
  return (await chrome.runtime.sendMessage(message)) as TResponse;
}

function getStatusBannerClass(result: LastSyncResult | null): string {
  if (!result) {
    return "banner";
  }
  switch (result.status) {
    case "ok":
      return "banner banner-ok";
    case "partial":
    case "rate_limited":
    case "auth_required":
    case "challenge":
      return "banner banner-warn";
    case "unauthorized":
    case "error":
      return "banner banner-error";
    case "idle":
      return "banner";
  }
}

export default function IndexPopup() {
  const [loading, setLoading] = useState(true);
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [config, setConfig] = useState<ExtensionConfig>({
    instagramUsername: "",
    autoSyncEnabled: false,
    syncIntervalMinutes: MIN_SYNC_INTERVAL_MINUTES,
  });
  const [syncState, setSyncState] = useState<SyncState>({
    lastSyncAt: null,
    syncLockUntil: null,
    lastSyncResult: null,
  });

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [usernameInput, setUsernameInput] = useState("");
  const [intervalInput, setIntervalInput] = useState(String(MIN_SYNC_INTERVAL_MINUTES));
  const [configError, setConfigError] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);

  const refreshStatus = useCallback(async () => {
    const status = await sendBackgroundMessage<GetStatusResponse>({ type: "GET_STATUS" });
    setAuth(status.auth);
    setConfig(status.config);
    setSyncState(status.syncState);
    setUsernameInput(status.config.instagramUsername);
    setIntervalInput(String(status.config.syncIntervalMinutes));
  }, []);

  useEffect(() => {
    void refreshStatus()
      .catch((err) => {
        setConfigError(err instanceof Error ? err.message : "Failed to load extension status.");
      })
      .finally(() => {
        setLoading(false);
      });
  }, [refreshStatus]);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError(null);
    setSigningIn(true);

    try {
      await loginAndStoreExtensionToken(email, password);
      setPassword("");
      await refreshStatus();
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    setConfigError(null);
    try {
      await sendBackgroundMessage<ClearAuthResponse>({ type: "CLEAR_AUTH" });
      await refreshStatus();
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : "Failed to sign out.");
    }
  }

  async function updateConfig(patch: Partial<ExtensionConfig>) {
    setSavingConfig(true);
    setConfigError(null);
    try {
      const response = await sendBackgroundMessage<UpdateConfigResponse>({
        type: "UPDATE_CONFIG",
        config: patch,
      });
      setConfig(response.config);
      setUsernameInput(response.config.instagramUsername);
      setIntervalInput(String(response.config.syncIntervalMinutes));
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : "Failed to save settings.");
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleSaveUsername(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sanitized = trySanitizeUsername(usernameInput);
    if (!sanitized) {
      setConfigError("Enter a valid Instagram username (letters, numbers, dots, or underscores).");
      return;
    }
    await updateConfig({ instagramUsername: sanitized });
  }

  async function handleToggleAutoSync(enabled: boolean) {
    if (enabled && !canEnableAutoSync(auth, config.instagramUsername)) {
      setConfigError("Save a valid Instagram username before enabling auto-sync.");
      return;
    }
    await updateConfig({ autoSyncEnabled: enabled });
  }

  async function handleSaveInterval(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validated = validateIntervalInput(intervalInput);
    await updateConfig({ syncIntervalMinutes: validated });
  }

  async function handleSyncNow() {
    if (!trySanitizeUsername(config.instagramUsername) || syncingNow) {
      return;
    }
    setSyncingNow(true);
    setConfigError(null);
    try {
      await sendBackgroundMessage<LastSyncResult>({ type: "SYNC_NOW" });
      await refreshStatus();
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : "Sync request failed.");
    } finally {
      setSyncingNow(false);
    }
  }

  const hasSavedUsername = trySanitizeUsername(config.instagramUsername) !== null;
  const autoSyncAllowed = canEnableAutoSync(auth, config.instagramUsername);

  if (loading) {
    return (
      <main className="popup-root">
        <p className="popup-subtitle">Loading Video Analyzer…</p>
      </main>
    );
  }

  if (!auth) {
    return (
      <main className="popup-root">
        <header className="popup-header">
          <div>
            <h1 className="popup-title">Dorothy Bot</h1>
            <p className="popup-subtitle">Sync Instagram Saved Posts</p>
          </div>
        </header>

        <form className="card" onSubmit={(e) => void handleLogin(e)}>
          <div className="field">
            <label className="field-label" htmlFor="va-email">
              Email
            </label>
            <input
              id="va-email"
              className="input"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="va-password">
              Password
            </label>
            <input
              id="va-password"
              className="input"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {authError && (
            <div className="banner banner-error" role="alert">
              {authError}
            </div>
          )}

          <button className="btn btn-primary btn-full" type="submit" disabled={signingIn}>
            {signingIn ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <p className="notice">Solo posts públicos · Corre mientras Chrome está abierto.</p>
      </main>
    );
  }

  return (
    <main className="popup-root">
      <header className="popup-header">
        <div>
          <h1 className="popup-title">Dorothy Bot</h1>
          <p className="popup-subtitle">{auth.email}</p>
        </div>
        <button className="btn btn-secondary" type="button" onClick={() => void handleSignOut()}>
          Cerrar sesión
        </button>
      </header>

      <section className="card" aria-label="Sync settings">
        <form className="field" onSubmit={(e) => void handleSaveUsername(e)}>
          <label className="field-label" htmlFor="va-ig-username">
            Nombre de usuario de Instagram (requerido)
          </label>
          <div className="field-row">
            <input
              id="va-ig-username"
              className="input"
              type="text"
              placeholder="@yourhandle"
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
            />
            <button className="btn btn-secondary" type="submit" disabled={savingConfig}>
              Guardar
            </button>
          </div>
        </form>

        <div className="toggle-row">
          <div className="toggle-label">
            <label className="field-label" htmlFor="va-autosync">
              Auto-sincronizar
            </label>
            {!autoSyncAllowed && <p className="field-hint">Guarda un nombre de usuario de Instagram válido</p>}
          </div>
          <input
            id="va-autosync"
            className="checkbox"
            type="checkbox"
            checked={config.autoSyncEnabled && autoSyncAllowed}
            disabled={!autoSyncAllowed || savingConfig}
            onChange={(e) => void handleToggleAutoSync(e.target.checked)}
          />
        </div>

        <form className="field" onSubmit={(e) => void handleSaveInterval(e)}>
          <label className="field-label" htmlFor="va-interval">
            Intervalo de sincronización (minutos, min {MIN_SYNC_INTERVAL_MINUTES})
          </label>
          <div className="field-row">
            <input
              id="va-interval"
              className="input input-compact"
              type="number"
              min={MIN_SYNC_INTERVAL_MINUTES}
              step={1}
              value={intervalInput}
              onChange={(e) => setIntervalInput(e.target.value)}
            />
            <button className="btn btn-secondary" type="submit" disabled={savingConfig}>
              Aplicar
            </button>
          </div>
        </form>

        {configError && (
          <div className="banner banner-error" role="alert">
            {configError}
          </div>
        )}

        <button className="btn btn-primary btn-full" type="button" disabled={!hasSavedUsername || syncingNow} onClick={() => void handleSyncNow()}>
          {syncingNow ? "Sincronizando…" : "Sincronizar ahora"}
        </button>
      </section>

      <section className="card" aria-label="Sync status" aria-live="polite">
        <div className="status-meta">
          <span>Last sync</span>
          <span>{formatSyncTimestamp(syncState.lastSyncAt)}</span>
        </div>
        <div className={getStatusBannerClass(syncState.lastSyncResult)} role="status">
          {formatLastSyncStatus(syncState.lastSyncResult)}
        </div>
      </section>

      <p className="notice">Solo posts públicos · Corre mientras Chrome está abierto.</p>
    </main>
  );
}
