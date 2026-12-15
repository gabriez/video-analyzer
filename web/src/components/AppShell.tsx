"use client";

import { BookOpen, LogOut, Moon, Plus, Settings, Sun, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";

import { authApi } from "@/lib/api/AuthApiCalls";
import { getStoredToken } from "@/lib/api/client";

export function useThemeToggle() {
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const saved = window.localStorage.getItem("va_theme");
    const initial = saved === "dark" ? "dark" : "light";
    setTheme(initial);
    document.documentElement.setAttribute("data-theme", initial);
  }, []);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    window.localStorage.setItem("va_theme", next);
  }

  return { theme, toggleTheme };
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme } = useThemeToggle();
  const [ready, setReady] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [ingestUrl, setIngestUrl] = useState("");
  const [userQuery, setUserQuery] = useState("");

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      router.replace("/login");
      return;
    }
    setReady(true);
  }, [router]);

  function handleLogout() {
    authApi.logout();
    router.push("/login");
  }

  if (!ready) {
    return null;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Navegación Obsidian">
        <div className="brand">
          <span className="brand-orb" />
          <span>Video Analyzer</span>
        </div>

        <button type="button" className="btn btn-primary" onClick={() => setModalOpen(true)}>
          <Plus size={16} />
          Analizar enlace
        </button>

        <div className="nav-group">
          <span className="nav-label">Espacio</span>
          <Link href="/" className={`nav-item ${pathname === "/" ? "active" : ""}`}>
            <BookOpen size={16} />
            Bóveda
          </Link>
        </div>

        <div className="sidebar-footer">
          <Link href="/settings" className={`nav-item ${pathname === "/settings" ? "active" : ""}`}>
            <Settings size={15} />
            Configuración
          </Link>
          <button type="button" className="btn" onClick={toggleTheme}>
            {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
            {theme === "dark" ? "Modo claro" : "Modo oscuro"}
          </button>
          <button type="button" className="btn" onClick={handleLogout}>
            <LogOut size={15} />
            Cerrar sesión
          </button>
        </div>
      </aside>

      <main className="main-area">{children}</main>

      {modalOpen && (
        <dialog open className="modal-backdrop" aria-modal="true">
          <div className="modal card">
            <div className="card-head">
              <strong>Analizar nuevo enlace</strong>
              <button type="button" className="btn" onClick={() => setModalOpen(false)}>
                <X size={15} />
              </button>
            </div>
            <div className="field">
              <label htmlFor="ingest-url">URL del video o carrusel</label>
              <input
                id="ingest-url"
                className="input"
                type="url"
                value={ingestUrl}
                onChange={(e) => setIngestUrl(e.target.value)}
                placeholder="https://www.instagram.com/reel/..."
              />
            </div>
            <div className="field">
              <label htmlFor="ingest-query">¿En qué quieres que me enfoque? (opcional, máx. 500)</label>
              <textarea
                id="ingest-query"
                className="input"
                rows={3}
                maxLength={500}
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Ej: Resume los comandos y herramientas mencionadas"
              />
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setModalOpen(false);
                setIngestUrl("");
                setUserQuery("");
              }}
            >
              Enviar al asistente
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}
