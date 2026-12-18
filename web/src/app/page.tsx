"use client";

import { useCallback, useEffect, useState } from "react";

import { AppShell } from "@/components/AppShell";
import { NoteRow } from "@/components/NoteRow";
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

  const hasActiveFilters = Boolean(platform || statusFilter || search.trim());

  return (
    <AppShell onIngested={() => void loadLinks()}>
      <div className="page-header">
        <h1>Tu bóveda de conocimiento</h1>
        <p className="subtitle">Haz clic en cualquier enlace completado para abrir su documento Markdown.</p>
      </div>

      <div className="filters">
        <fieldset className="pills m-0 border-0 p-0">
          <legend className="sr-only">Filtrar por plataforma</legend>
          {PLATFORMS.map((p) => (
            <button
              key={p.label}
              type="button"
              aria-pressed={platform === p.id}
              className={`pill ${platform === p.id ? "active" : ""}`}
              onClick={() => setPlatform(p.id)}
            >
              {p.label}
            </button>
          ))}
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Buscar notas por título o etiqueta"
            className="input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por título o etiqueta..."
          />
          <select aria-label="Filtrar por estado" className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">Todos los estados</option>
            <option value="completed">Completado</option>
            <option value="processing">Procesando</option>
            <option value="queued">En cola</option>
            <option value="failed">Fallido</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="error-banner mb-4 flex flex-wrap items-center justify-between gap-3" role="alert">
          <span>{error}</span>
          <button type="button" className="btn" onClick={() => void loadLinks()}>
            Reintentar
          </button>
        </div>
      )}

      {loading ? (
        <div className="note-list" aria-busy="true">
          <span className="sr-only">Cargando tu bóveda...</span>
          {[1, 2, 3].map((row) => (
            <div key={row} className="note-row animate-pulse">
              <span className="h-6 w-16 rounded-full bg-surface" />
              <div className="space-y-2">
                <div className="h-4 w-2/3 rounded bg-surface" />
                <div className="h-3 w-1/3 rounded bg-surface" />
              </div>
              <span className="h-6 w-24 rounded-full bg-surface" />
              <span className="h-4 w-28 rounded bg-surface" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="card items-start">
          <strong>{hasActiveFilters ? "No hay notas que coincidan" : "No hay notas todavía"}</strong>
          <p className="subtitle">
            {hasActiveFilters
              ? "Prueba ajustando la búsqueda o limpiando los filtros activos."
              : "Envía un enlace desde Telegram o usa el botón Analizar enlace en la barra izquierda."}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setPlatform("");
                setStatusFilter("");
                setSearch("");
              }}
            >
              Limpiar filtros
            </button>
          )}
        </div>
      ) : (
        <div className="note-list">
          {items.map((item) => (
            <NoteRow key={item.id} item={item} onRetried={() => void loadLinks()} />
          ))}
        </div>
      )}
    </AppShell>
  );
}
