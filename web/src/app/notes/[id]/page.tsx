"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { AppShell } from "@/components/AppShell";
import { linksApi } from "@/lib/api/LinksApiCalls";
import { routes } from "@/shared/constants";
import type { AnalyzedLinkDetail } from "@/types/api";

export default function NoteDocumentPage() {
  const params = useParams<{ id: string }>();
  const [detail, setDetail] = useState<AnalyzedLinkDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      if (!params?.id) return;
      setLoading(true);
      const res = await linksApi.getById(params.id);
      setLoading(false);
      if (!res.status || !res.data) {
        setError(Array.isArray(res.message) ? res.message.join(", ") : res.message);
        return;
      }
      setDetail(res.data);
    }
    void load();
  }, [params?.id]);

  const tags: string[] = (() => {
    if (!detail?.link.tags_json) return [];
    try {
      const parsed = JSON.parse(detail.link.tags_json);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  })();

  return (
    <AppShell>
      <div style={{ marginBottom: "18px" }}>
        <Link href={routes.home} className="btn">
          ← Volver a la bóveda
        </Link>
      </div>

      {loading ? (
        <p className="subtitle">Cargando documento...</p>
      ) : error || !detail ? (
        <div className="error-banner">{error || "Documento no encontrado."}</div>
      ) : (
        <article className="doc-page">
          <div>
            <span className="badge badge-ok" style={{ marginBottom: "10px" }}>
              Listo en Obsidian
            </span>
            <h1>{detail.link.title || detail.link.canonical_url}</h1>
            <p className="mono subtitle" style={{ marginTop: "6px", wordBreak: "break-all" }}>
              {detail.link.canonical_url}
            </p>
          </div>

          <div className="doc-meta">
            {detail.link.creator && <span className="badge badge-neutral">{detail.link.creator}</span>}
            {detail.link.category && <span className="badge badge-neutral">{detail.link.category}</span>}
            {tags.map((tag) => (
              <span key={tag} className="badge badge-neutral">
                #{tag}
              </span>
            ))}
          </div>

          {detail.link.user_query && (
            <div className="doc-callout">
              <strong style={{ fontSize: "0.84rem", display: "block", marginBottom: "4px" }}>Enfoque solicitado</strong>
              <span>{detail.link.user_query}</span>
            </div>
          )}

          {detail.chunks.length > 0 ? (
            detail.chunks.map((chunk) => (
              <div key={chunk.id} className="doc-section">
                <h2>{chunk.section_title}</h2>
                <p style={{ whiteSpace: "pre-wrap" }}>{chunk.chunk_text}</p>
              </div>
            ))
          ) : (
            <div className="doc-section">
              <p style={{ whiteSpace: "pre-wrap" }}>{detail.markdown_preview || detail.link.summary_tldr || "Sin contenido disponible."}</p>
            </div>
          )}
        </article>
      )}
    </AppShell>
  );
}
