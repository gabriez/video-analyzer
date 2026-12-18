"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";

import { linksApi } from "@/lib/api/LinksApiCalls";
import { routes } from "@/shared/constants";
import type { AnalyzedLinkSummary } from "@/types/api";

interface NoteRowProps {
  item: AnalyzedLinkSummary;
  onRetried?: () => void;
}

export function NoteRow({ item, onRetried }: NoteRowProps) {
  const [retrying, setRetrying] = useState(false);
  const isCompleted = item.status === "completed";
  const isWorking = item.status === "queued" || item.status === "processing";

  async function handleRetry() {
    setRetrying(true);
    const res = await linksApi.retry(item.id);
    setRetrying(false);
    if (res.status) {
      onRetried?.();
    }
  }

  if (isCompleted) {
    return (
      <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
        <Link href={routes.noteDetail(item.id)} className="note-row">
          <span className="badge badge-neutral w-fit max-sm:order-1">{item.platform}</span>
          <div className="min-w-0 max-sm:order-3 max-sm:col-span-2">
            <strong className="block break-words">{item.title || item.canonical_url}</strong>
            <div className="subtitle truncate">{[item.creator, item.category].filter(Boolean).join(" · ") || "Sin categoría"}</div>
          </div>
          <span className="badge badge-ok justify-self-end max-sm:order-2">Completado</span>
          <span className="font-medium text-accent whitespace-nowrap max-sm:order-4 max-sm:col-span-2 max-sm:justify-self-end">
            Abrir documento →
          </span>
        </Link>
      </motion.div>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="note-row cursor-default">
      <span className="badge badge-neutral w-fit max-sm:order-1">{item.platform}</span>
      <div className="min-w-0 max-sm:order-3 max-sm:col-span-2">
        <strong className="block break-words">{item.title || item.canonical_url}</strong>
        <div className="subtitle break-words">{item.error_message || [item.creator, item.category].filter(Boolean).join(" · ") || "En proceso"}</div>
      </div>
      {isWorking ? (
        <span className="badge badge-warn justify-self-end max-sm:order-2">
          <span className="pulse-dot" />
          {item.status === "queued" ? "En cola" : "Procesando"}
        </span>
      ) : (
        <span className="badge badge-err justify-self-end max-sm:order-2">Fallido</span>
      )}
      {isWorking ? (
        <span className="subtitle whitespace-nowrap max-sm:order-4 max-sm:col-span-2 max-sm:justify-self-end">Analizando…</span>
      ) : (
        <button type="button" className="btn max-sm:order-4 max-sm:col-span-2 max-sm:justify-self-end" disabled={retrying} onClick={handleRetry}>
          {retrying ? "Reintentando..." : "Reintentar"}
        </button>
      )}
    </motion.div>
  );
}
