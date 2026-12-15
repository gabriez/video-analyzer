"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { AppShell } from "@/components/AppShell";
import { linksApi } from "@/lib/api/LinksApiCalls";
import type { AnalyzedLinkSummary } from "@/types/api";

const PLATFORMS = [
  { id: "", label: "Todas" },
  { id: "tiktok", label: "TikTok" },
  { id: "instagram", label: "Instagram" },
  { id: "youtube", label: "YouTube" },
  { id: "x", label: "X" },
];

export default function VaultPage() {
  const [items, setItems] = useState<AnalyzedLinkSummary[]>([]);
  const [platform, setPlatform] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLinks = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await linksApi.list({
      platform: platform || undefined,
      status: statusFilter || undefined,
      search: search.trim() || undefined,
    });
    setLoading(false);

    if (!res.status || !res.data) {
      setError(Array.isArray(res.message) ? res.message.join(", ") : res.message);
      return;
    }
    setItems(res.data);
  }, [platform, statusFilter, search]);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  return (
    <AppShell>
      <div className="page-header">
        <h1>Tu bóveda de conocimiento</h1>
        <p className="subtitle">Haz clic en cualquier enlace completado para abrir su documento Markdown.</p>
      </div>

      <div className="filters">
        <div className="pills">
          {PLATFORMS.map((p) => (
            <button key={p.label} type="button" className={`pill ${platform === p.id ? "active" : ""}`} onClick={() => setPlatform(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <input
            className="input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por título o etiqueta..."
          />
          <select className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">Todos los estados</option>
            <option value="completed">Completado</option>
            <option value="processing">Procesando</option>
            <option value="queued">En cola</option>
            <option value="failed">Fallido</option>
          </select>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}

      {loading ? (
        <p className="subtitle">Cargando tu bóveda...</p>
      ) : items.length === 0 ? (
        <div className="card">
          <strong>No hay notas todavía</strong>
          <p className="subtitle">Envía un enlace desde Telegram o usa el botón Analizar enlace en la barra izquierda.</p>
        </div>
      ) : (
        <div className="note-list">
          {items.map((item) => {
            const isCompleted = item.status === "completed";
            const isWorking = item.status === "queued" || item.status === "processing";

            if (isCompleted) {
              return (
                <Link key={item.id} href={`/notes/${item.id}`} className="note-row">
                  <span className="badge badge-neutral">{item.platform}</span>
                  <div>
                    <strong>{item.title || item.canonical_url}</strong>
                    <div className="subtitle">{[item.creator, item.category].filter(Boolean).join(" · ") || "Sin categoría"}</div>
                  </div>
                  <span className="badge badge-ok">Completado</span>
                  <span style={{ color: "var(--accent)", fontWeight: 500 }}>Abrir documento →</span>
                </Link>
              );
            }

            return (
              <div key={item.id} className="note-row" style={{ cursor: "default" }}>
                <span className="badge badge-neutral">{item.platform}</span>
                <div>
                  <strong>{item.title || item.canonical_url}</strong>
                  <div className="subtitle">{item.error_message || [item.creator, item.category].filter(Boolean).join(" · ") || "En proceso"}</div>
                </div>
                {isWorking ? (
                  <span className="badge badge-warn">
                    <span className="pulse-dot" />
                    {item.status === "queued" ? "En cola" : "Procesando"}
                  </span>
                ) : (
                  <span className="badge badge-err">Fallido</span>
                )}
                <span className="subtitle">{isWorking ? "Analizando…" : "Reenviar enlace"}</span>
              </div>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
