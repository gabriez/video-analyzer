"use client";

import { X } from "lucide-react";
import { useState } from "react";

import { TelegramLogo } from "@/components/logos/TelegramLogo";
import { Modal } from "@/components/Modal";
import { connectionsApi } from "@/lib/api/ConnectionsApiCalls";

interface TelegramModalProps {
  open: boolean;
  onClose: () => void;
}

export function TelegramModal({ open, onClose }: TelegramModalProps) {
  const [deepLink, setDeepLink] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGenerate() {
    setError(null);
    setLoading(true);
    const res = await connectionsApi.generateTelegramToken();
    setLoading(false);

    if (!res.status || !res.data) {
      setError(Array.isArray(res.message) ? res.message.join(", ") : res.message);
      return;
    }

    setDeepLink(res.data.deepLink);
  }

  return (
    <Modal open={open} onClose={onClose}>
      <div className="card-head">
        <span style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
          <TelegramLogo />
          <strong>Notificaciones en Telegram</strong>
        </span>
        <button type="button" className="btn" onClick={onClose} aria-label="Cerrar">
          <X size={15} />
        </button>
      </div>

      <p className="subtitle">
        Genera un enlace temporal de 10 minutos para vincular tu chat con Dorothy y recibir avisos cuando tus análisis terminen.
      </p>

      {error && <div className="error-banner">{error}</div>}

      {deepLink && (
        <a
          href={deepLink}
          target="_blank"
          rel="noreferrer"
          className="input mono"
          style={{ wordBreak: "break-all", textDecoration: "none", color: "var(--accent)" }}
        >
          {deepLink}
        </a>
      )}

      <button type="button" className="btn btn-primary" disabled={loading} onClick={handleGenerate}>
        {loading ? "Generando..." : "Generar enlace temporal"}
      </button>
    </Modal>
  );
}
