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
import { type PopupTheme, usePopupTheme } from "./popup/usePopupTheme";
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

const DOROTHY_ICON_PATH = "icon128.png";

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

function getStatusBadge(result: LastSyncResult | null, syncingNow: boolean): { className: string; label: string; pulse: boolean } {
  if (syncingNow) {
    return { className: "badge badge-ok", label: "Sincronizando", pulse: true };
  }
  if (!result || result.status === "idle") {
    return { className: "badge badge-neutral", label: "En espera", pulse: false };
  }
  switch (result.status) {
    case "ok":
      return { className: "badge badge-ok", label: "Listo", pulse: false };
    case "partial":
    case "rate_limited":
    case "auth_required":
    case "challenge":
      return { className: "badge badge-warn", label: "Atención", pulse: false };
    case "unauthorized":
    case "error":
      return { className: "badge badge-err", label: "Error", pulse: false };
  }
}

function ThemeToggleButton({ theme, onToggle }: { theme: PopupTheme; onToggle: () => void }) {
  const label = theme === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro";
  return (
    <button type="button" className="icon-btn" onClick={onToggle} aria-label={label} title={label}>
      {theme === "dark" ? (
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      ) : (
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      )}
    </button>
  );
}

function getExtensionIconSrc(): string {
  if (typeof chrome !== "undefined" && chrome.runtime?.getManifest && chrome.runtime?.getURL) {
    const manifestIcon = chrome.runtime.getManifest().icons?.["128"];
    if (manifestIcon) {
      return chrome.runtime.getURL(manifestIcon);
    }
  }
  return DOROTHY_ICON_PATH;
}

export default function IndexPopup() {
  const { theme, toggleTheme } = usePopupTheme();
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

  const iconSrc = getExtensionIconSrc();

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
        setConfigError(err instanceof Error ? err.message : "No se pudo cargar el estado de la extensión.");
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
      setConfigError(err instanceof Error ? err.message : "No se pudo cerrar la sesión.");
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
      setConfigError(err instanceof Error ? err.message : "No se pudo guardar la configuración.");
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleSaveUsername(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sanitized = trySanitizeUsername(usernameInput);
    if (!sanitized) {
      setConfigError("Ingresa un usuario de Instagram válido (letras, números, puntos o guiones bajos).");
      return;
    }
    await updateConfig({ instagramUsername: sanitized });
  }

  async function handleToggleAutoSync(enabled: boolean) {
    if (enabled && !canEnableAutoSync(auth, config.instagramUsername)) {
      setConfigError("Guarda un usuario de Instagram válido antes de activar la sincronización automática.");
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
      setConfigError(err instanceof Error ? err.message : "La solicitud de sincronización falló.");
    } finally {
      setSyncingNow(false);
    }
  }

  const hasSavedUsername = trySanitizeUsername(config.instagramUsername) !== null;
  const autoSyncAllowed = canEnableAutoSync(auth, config.instagramUsername);
  const statusBadge = getStatusBadge(syncState.lastSyncResult, syncingNow);

  if (loading) {
    return (
      <>
        <div className="ambient" aria-hidden="true" />
        <main className="popup-root">
          <div className="card">
            <p className="popup-subtitle">Cargando Dorothy Bot…</p>
          </div>
        </main>
      </>
    );
  }

  if (!auth) {
    return (
      <>
        <div className="ambient" aria-hidden="true" />
        <main className="popup-root">
          <div className="popup-header">
            <span className="brand-pill">Dorothy Bot · Extensión</span>
            <ThemeToggleButton theme={theme} onToggle={toggleTheme} />
          </div>

          <form className="card" onSubmit={(e) => void handleLogin(e)}>
            <div className="auth-header">
              <img src={iconSrc} alt="Dorothy Bot" className="brand-icon-lg" />
              <h1>Bienvenido de vuelta</h1>
              <p>Sincroniza tus guardados de Instagram y conviértelos en notas listas para tu bóveda.</p>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="va-email">
                Correo electrónico
              </label>
              <input
                id="va-email"
                className="input"
                type="email"
                autoComplete="username"
                placeholder="tu@correo.com"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="va-password">
                Contraseña
              </label>
              <input
                id="va-password"
                className="input"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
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
              {signingIn ? "Entrando…" : "Entrar a mi bóveda"}
            </button>
          </form>

          <p className="microcopy">Solo publicaciones públicas · Sin cookies de sesión · Corre mientras Chrome está abierto.</p>
        </main>
      </>
    );
  }

  return (
    <>
      <div className="ambient" aria-hidden="true" />
      <main className="popup-root">
        <header className="popup-header">
          <div className="header-brand">
            <img src={iconSrc} alt="Dorothy Bot" className="brand-icon" />
            <div style={{ minWidth: 0 }}>
              <h1 className="popup-title">Dorothy Bot</h1>
              <p className="popup-subtitle">{auth.email}</p>
            </div>
          </div>
          <div className="header-actions">
            <ThemeToggleButton theme={theme} onToggle={toggleTheme} />
            <button className="btn btn-secondary btn-compact" type="button" onClick={() => void handleSignOut()}>
              Salir
            </button>
          </div>
        </header>

        <section className="card" aria-label="Configuración de sincronización">
          <div className="card-head">
            <span className="card-title">Configuración</span>
          </div>

          <form className="field" onSubmit={(e) => void handleSaveUsername(e)}>
            <label className="field-label" htmlFor="va-ig-username">
              Usuario de Instagram (requerido)
            </label>
            <div className="field-row">
              <input
                id="va-ig-username"
                className="input mono"
                type="text"
                placeholder="@tu_usuario"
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
                Sincronización automática
              </label>
              {!autoSyncAllowed && <p className="field-hint">Guarda un usuario válido para activarla.</p>}
            </div>
            <label className="switch">
              <input
                id="va-autosync"
                type="checkbox"
                checked={config.autoSyncEnabled && autoSyncAllowed}
                disabled={!autoSyncAllowed || savingConfig}
                onChange={(e) => void handleToggleAutoSync(e.target.checked)}
              />
              <span className="switch-track" aria-hidden="true" />
            </label>
          </div>

          <form className="field" onSubmit={(e) => void handleSaveInterval(e)}>
            <label className="field-label" htmlFor="va-interval">
              Intervalo (minutos, mín. {MIN_SYNC_INTERVAL_MINUTES})
            </label>
            <div className="field-row">
              <input
                id="va-interval"
                className="input input-compact mono"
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

        <section className="card" aria-label="Estado de sincronización" aria-live="polite">
          <div className="card-head">
            <span className="card-title">Estado</span>
            <span className={statusBadge.className}>
              {statusBadge.pulse && <span className="pulse-dot" aria-hidden="true" />}
              {statusBadge.label}
            </span>
          </div>
          <div className="status-meta">
            <span>Última sincronización</span>
            <span className="mono">{formatSyncTimestamp(syncState.lastSyncAt)}</span>
          </div>
          <div className={getStatusBannerClass(syncState.lastSyncResult)} role="status">
            {formatLastSyncStatus(syncState.lastSyncResult)}
          </div>
        </section>

        <p className="microcopy">Solo publicaciones públicas · Sin cookies de sesión · Corre mientras Chrome está abierto.</p>
      </main>
    </>
  );
}
