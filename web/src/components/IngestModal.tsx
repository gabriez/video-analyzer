"use client";

import { useForm } from "@tanstack/react-form";
import { X } from "lucide-react";
import { useState } from "react";

import { Modal } from "@/components/Modal";
import { linksApi } from "@/lib/api/LinksApiCalls";

interface IngestModalProps {
  open: boolean;
  onClose: () => void;
  onIngested?: () => void;
}

export function IngestModal({ open, onClose, onIngested }: IngestModalProps) {
  const [error, setError] = useState<string | null>(null);

  const form = useForm({
    defaultValues: {
      url: "",
      user_query: "",
    },
    onSubmit: async ({ value }) => {
      setError(null);
      const res = await linksApi.ingestVideo({
        url: value.url.trim(),
        user_query: value.user_query.trim() || undefined,
      });

      if (!res.status) {
        setError(Array.isArray(res.message) ? res.message.join(", ") : res.message);
        return;
      }

      form.reset();
      onIngested?.();
      onClose();
    },
  });

  return (
    <Modal open={open} onClose={onClose}>
      <div className="card-head">
        <strong>Analizar nuevo enlace</strong>
        <button type="button" className="btn" onClick={onClose} aria-label="Cerrar">
          <X size={15} />
        </button>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
        className="flex flex-col gap-3.5"
      >
        <form.Field name="url">
          {(field) => (
            <div className="field">
              <label htmlFor="ingest-url">URL del video o carrusel</label>
              <input
                id="ingest-url"
                className="input"
                type="url"
                required
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="https://www.instagram.com/reel/..."
              />
            </div>
          )}
        </form.Field>

        <form.Field name="user_query">
          {(field) => (
            <div className="field">
              <label htmlFor="ingest-query">¿En qué quieres que me enfoque? (opcional, máx. 500)</label>
              <textarea
                id="ingest-query"
                className="input"
                rows={3}
                maxLength={500}
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="Ej: Resume los comandos y herramientas mencionadas"
              />
            </div>
          )}
        </form.Field>

        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
              {isSubmitting ? "Enviando..." : "Enviar a Dorothy Bot"}
            </button>
          )}
        </form.Subscribe>
      </form>
    </Modal>
  );
}
