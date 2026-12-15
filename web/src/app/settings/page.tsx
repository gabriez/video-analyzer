"use client";

import { X } from "lucide-react";
import { useState } from "react";

import { AppShell } from "@/components/AppShell";

type ActiveProviderModal = "github" | "mega" | "telegram" | null;

function GitHubLogo() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55 0-.27-.01-1.17-.02-2.12-3.2.69-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11.05 11.05 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.41-2.69 5.38-5.25 5.67.41.35.78 1.05.78 2.12 0 1.53-.01 2.76-.01 3.14 0 .3.21.66.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

function MegaLogo() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="#D9272E" />
      <path d="M6.8 16V8h2.1l3.1 4.1L15.1 8h2.1v8h-2v-4.7L12 15.2l-3.2-3.9V16h-2Z" fill="#FFFFFF" />
    </svg>
  );
}

function TelegramLogo() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="#26A5E4" />
      <path
        d="M16.9 7.8 6.4 11.9c-.7.3-.7.7-.1.9l2.7.8 6.2-3.9c.3-.2.6-.1.3.1l-5 4.5-.2 2.8c.3 0 .4-.1.6-.3l1.4-1.4 2.9 2.1c.5.3.9.1 1-.5l1.9-8.8c.2-.7-.3-1-.9-.7Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

export default function SettingsPage() {
  const [activeModal, setActiveModal] = useState<ActiveProviderModal>(null);
  const [githubRepo, setGithubRepo] = useState("gabriel/obsidian-vault");
  const [megaEmail, setMegaEmail] = useState("");
  const [megaPassword, setMegaPassword] = useState("");
  const [megaFolder, setMegaFolder] = useState("/Obsidian");
  const [megaLinked, setMegaLinked] = useState(false);
  const [telegramLink, setTelegramLink] = useState<string | null>(null);

  function handleMegaSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMegaEmail("");
    setMegaPassword("");
    setMegaLinked(true);
    setActiveModal(null);
  }

  function handleGenerateTelegramLink() {
    const token = Math.random().toString(36).slice(2, 10);
    setTelegramLink(`https://t.me/VideoVaultBot?start=${token}`);
  }

  return (
    <AppShell>
      <div className="page-header">
        <h1>Configuración</h1>
        <p className="subtitle">Administra tus conexiones de sincronización y notificaciones de Telegram.</p>
      </div>

      <div className="grid-3">
        <button type="button" className="card" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => setActiveModal("github")}>
          <div className="card-head">
            <span style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
              <GitHubLogo />
              <strong>GitHub</strong>
            </span>
            <span className="badge badge-ok">Conectado</span>
          </div>
          <p className="subtitle">Repositorio destino para tus notas en Markdown.</p>
          <span style={{ color: "var(--accent)", fontWeight: 500, marginTop: "auto" }}>Configurar →</span>
        </button>

        <button type="button" className="card" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => setActiveModal("mega")}>
          <div className="card-head">
            <span style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
              <MegaLogo />
              <strong>Mega Sync</strong>
            </span>
            <span className={`badge ${megaLinked ? "badge-ok" : "badge-neutral"}`}>{megaLinked ? "Conectado" : "Sin vincular"}</span>
          </div>
          <p className="subtitle">Respaldo automático de notas y medios en tu nube.</p>
          <span style={{ color: "var(--accent)", fontWeight: 500, marginTop: "auto" }}>{megaLinked ? "Actualizar →" : "Vincular cuenta →"}</span>
        </button>

        <button type="button" className="card" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => setActiveModal("telegram")}>
          <div className="card-head">
            <span style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
              <TelegramLogo />
              <strong>Telegram</strong>
            </span>
            <span className="badge badge-warn">
              <span className="pulse-dot" />
              Notificaciones
            </span>
          </div>
          <p className="subtitle">Recibe resúmenes y consulta tu bóveda desde el bot.</p>
          <span style={{ color: "var(--accent)", fontWeight: 500, marginTop: "auto" }}>Configurar bot →</span>
        </button>
      </div>

      {activeModal && (
        <dialog open className="modal-backdrop" aria-modal="true">
          <div className="modal card">
            {activeModal === "github" && (
              <>
                <div className="card-head">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
                    <GitHubLogo />
                    <strong>Configurar GitHub</strong>
                  </span>
                  <button type="button" className="btn" onClick={() => setActiveModal(null)}>
                    <X size={15} />
                  </button>
                </div>
                <div className="field">
                  <label htmlFor="gh-repo">Repositorio destino</label>
                  <input id="gh-repo" className="input mono" value={githubRepo} onChange={(e) => setGithubRepo(e.target.value)} />
                </div>
                <button type="button" className="btn btn-primary" onClick={() => setActiveModal(null)}>
                  Guardar repositorio
                </button>
              </>
            )}

            {activeModal === "mega" && (
              <form onSubmit={handleMegaSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                <div className="card-head">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
                    <MegaLogo />
                    <strong>Vincular Mega Sync</strong>
                  </span>
                  <button type="button" className="btn" onClick={() => setActiveModal(null)}>
                    <X size={15} />
                  </button>
                </div>
                <div className="field">
                  <label htmlFor="mega-email">Correo de Mega</label>
                  <input
                    id="mega-email"
                    className="input"
                    type="email"
                    required
                    value={megaEmail}
                    onChange={(e) => setMegaEmail(e.target.value)}
                    placeholder="tu@correo.com"
                  />
                </div>
                <div className="field">
                  <label htmlFor="mega-pass">Contraseña de Mega</label>
                  <input
                    id="mega-pass"
                    className="input"
                    type="password"
                    required
                    value={megaPassword}
                    onChange={(e) => setMegaPassword(e.target.value)}
                    placeholder="••••••••"
                  />
                </div>
                <div className="field">
                  <label htmlFor="mega-folder">Carpeta destino</label>
                  <input id="mega-folder" className="input mono" value={megaFolder} onChange={(e) => setMegaFolder(e.target.value)} />
                </div>
                <p className="microcopy">Tus credenciales se usan una sola vez para iniciar sesión; ni tu correo ni tu contraseña se guardan.</p>
                <button type="submit" className="btn btn-primary">
                  Vincular Mega
                </button>
              </form>
            )}

            {activeModal === "telegram" && (
              <>
                <div className="card-head">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
                    <TelegramLogo />
                    <strong>Notificaciones en Telegram</strong>
                  </span>
                  <button type="button" className="btn" onClick={() => setActiveModal(null)}>
                    <X size={15} />
                  </button>
                </div>
                <p className="subtitle">
                  Genera un enlace temporal de 10 minutos para vincular tu chat y recibir avisos cuando tus análisis terminen.
                </p>
                {telegramLink && (
                  <div className="input mono" style={{ wordBreak: "break-all" }}>
                    {telegramLink}
                  </div>
                )}
                <button type="button" className="btn btn-primary" onClick={handleGenerateTelegramLink}>
                  Generar enlace temporal
                </button>
              </>
            )}
          </div>
        </dialog>
      )}
    </AppShell>
  );
}
