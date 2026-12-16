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
  const [status, setStatus] = useState<ConnectionsStatus>({
    github: { connected: false, repo: null },
    mega: { connected: false, megaFolder: "/Obsidian" },
    telegram: { connected: false },
  });

  const loadStatus = useCallback(async () => {
    const res = await connectionsApi.getStatus();
    if (res.status && res.data) {
      setStatus(res.data);
    }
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
        <div className="microcopy" style={{ marginBottom: "16px", borderLeft: "3px solid var(--accent)" }}>
          GitHub vinculado correctamente. Ahora puedes configurar tu repositorio destino.
        </div>
      )}
      {githubNotice === "error" && (
        <div className="error-banner" style={{ marginBottom: "16px" }}>
          No se pudo completar la vinculación con GitHub. Inténtalo nuevamente.
        </div>
      )}

      <div className="grid-3">
        <button type="button" className="card" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => setActiveModal("github")}>
          <div className="card-head">
            <span style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
              <GitHubLogo />
              <span className="subtitle">GitHub</span>
            </span>
            <span className={`badge ${status.github.connected ? "badge-ok" : "badge-neutral"}`}>
              {status.github.connected ? "Conectado" : "Sin vincular"}
            </span>
          </div>
          <p className="subtitle">Repositorio destino para tus notas en Markdown.</p>
          <span style={{ color: "var(--accent)", fontWeight: 500, marginTop: "auto" }}>Configurar →</span>
        </button>

        <button type="button" className="card" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => setActiveModal("mega")}>
          <div className="card-head">
            <span style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
              <MegaLogo />
              <span className="subtitle">Mega Sync</span>
            </span>
            <span className={`badge ${status.mega.connected ? "badge-ok" : "badge-neutral"}`}>
              {status.mega.connected ? "Conectado" : "Sin vincular"}
            </span>
          </div>
          <p className="subtitle">Respaldo automático de notas y medios en tu nube.</p>
          <span style={{ color: "var(--accent)", fontWeight: 500, marginTop: "auto" }}>
            {status.mega.connected ? "Actualizar →" : "Vincular cuenta →"}
          </span>
        </button>

        <button type="button" className="card" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => setActiveModal("telegram")}>
          <div className="card-head">
            <span style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
              <TelegramLogo />
              Telegram
              <span className="subtitle">Telegram</span>
            </span>
            <span className={`badge ${status.telegram.connected ? "badge-ok" : "badge-warn"}`}>
              {!status.telegram.connected && <span className="pulse-dot" />}
              {status.telegram.connected ? "Conectado" : "Notificaciones"}
            </span>
          </div>
          <p className="subtitle">Recibe resúmenes y consulta tu bóveda con Dorothy.</p>
          <span style={{ color: "var(--accent)", fontWeight: 500, marginTop: "auto" }}>Configurar Dorothy →</span>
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
