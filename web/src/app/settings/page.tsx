"use client";

import { useCallback, useEffect, useState } from "react";

import { AppShell } from "@/components/AppShell";
import { GitHubLogo } from "@/components/logos/GitHubLogo";
import { MegaLogo } from "@/components/logos/MegaLogo";
import { TelegramLogo } from "@/components/logos/TelegramLogo";
import { GitHubModal } from "@/components/settings/GitHubModal";
import { MegaModal } from "@/components/settings/MegaModal";
import { TelegramModal } from "@/components/settings/TelegramModal";
import { connectionsApi } from "@/lib/api/ConnectionsApiCalls";
import type { ConnectionsStatus } from "@/types/connections";

type ActiveProviderModal = "github" | "mega" | "telegram" | null;

export default function SettingsPage() {
  const [activeModal, setActiveModal] = useState<ActiveProviderModal>(null);
  const [githubNotice, setGithubNotice] = useState<"connected" | "error" | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<ConnectionsStatus>({
    github: { connected: false, repo: null },
    mega: { connected: false, megaFolder: "/Obsidian" },
    telegram: { connected: false },
  });

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await connectionsApi.getStatus();
    setLoading(false);
    if (!res.status || !res.data) {
      setError(Array.isArray(res.message) ? res.message.join(", ") : res.message || "No se pudo cargar el estado de las conexiones.");
      return;
    }
    setStatus(res.data);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gh = params.get("github");
    if (gh === "connected" || gh === "error") {
      setGithubNotice(gh);
    }
    void loadStatus();
  }, [loadStatus]);

  return (
    <AppShell>
      <div className="page-header">
        <h1>Configuración</h1>
        <p className="subtitle">Administra tus conexiones de sincronización y notificaciones de Telegram.</p>
      </div>

      {githubNotice === "connected" && (
        <div className="microcopy mb-4 border border-accent/30">GitHub vinculado correctamente. Ahora puedes configurar tu repositorio destino.</div>
      )}
      {githubNotice === "error" && (
        <div className="error-banner mb-4" role="alert">
          No se pudo completar la vinculación con GitHub. Inténtalo nuevamente.
        </div>
      )}
      {error && (
        <div className="error-banner mb-4 flex flex-wrap items-center justify-between gap-3" role="alert">
          <span>{error}</span>
          <button type="button" className="btn" onClick={() => void loadStatus()}>
            Reintentar
          </button>
        </div>
      )}

      <div className="grid-3">
        <button type="button" className="card cursor-pointer text-left" onClick={() => setActiveModal("github")}>
          <div className="card-head">
            <span className="inline-flex items-center gap-2.5 font-semibold text-ink">
              <GitHubLogo />
              <span>GitHub</span>
            </span>
            <span className={`badge ${loading ? "badge-neutral" : status.github.connected ? "badge-ok" : "badge-neutral"}`}>
              {loading ? "Cargando..." : status.github.connected ? "Conectado" : "Sin vincular"}
            </span>
          </div>
          <p className="subtitle">Repositorio destino para tus notas en Markdown.</p>
          <span className="mt-auto font-medium text-accent">Configurar →</span>
        </button>

        <button type="button" className="card cursor-pointer text-left" onClick={() => setActiveModal("mega")}>
          <div className="card-head">
            <span className="inline-flex items-center gap-2.5 font-semibold text-ink">
              <MegaLogo />
              <span>Mega Sync</span>
            </span>
            <span className={`badge ${loading ? "badge-neutral" : status.mega.connected ? "badge-ok" : "badge-neutral"}`}>
              {loading ? "Cargando..." : status.mega.connected ? "Conectado" : "Sin vincular"}
            </span>
          </div>
          <p className="subtitle">Respaldo automático de notas y medios en tu nube.</p>
          <span className="mt-auto font-medium text-accent">{status.mega.connected ? "Actualizar →" : "Vincular cuenta →"}</span>
        </button>

        <button type="button" className="card cursor-pointer text-left" onClick={() => setActiveModal("telegram")}>
          <div className="card-head">
            <span className="inline-flex items-center gap-2.5 font-semibold text-ink">
              <TelegramLogo />
              <span>Telegram</span>
            </span>
            <span className={`badge ${loading ? "badge-neutral" : status.telegram.connected ? "badge-ok" : "badge-warn"}`}>
              {!loading && !status.telegram.connected && <span className="pulse-dot" />}
              {loading ? "Cargando..." : status.telegram.connected ? "Conectado" : "Notificaciones"}
            </span>
          </div>
          <p className="subtitle">Recibe resúmenes y consulta tu bóveda con Dorothy Bot.</p>
          <span className="mt-auto font-medium text-accent">Configurar Dorothy Bot →</span>
        </button>
      </div>

      <GitHubModal
        open={activeModal === "github"}
        connected={status.github.connected}
        initialRepo={status.github.repo}
        onClose={() => setActiveModal(null)}
        onUpdated={() => void loadStatus()}
      />

      <MegaModal
        open={activeModal === "mega"}
        initialFolder={status.mega.megaFolder}
        onClose={() => setActiveModal(null)}
        onUpdated={() => void loadStatus()}
      />

      <TelegramModal open={activeModal === "telegram"} onClose={() => setActiveModal(null)} />
    </AppShell>
  );
}
