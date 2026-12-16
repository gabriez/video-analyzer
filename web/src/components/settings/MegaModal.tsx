"use client";

import { useForm } from "@tanstack/react-form";
import { X } from "lucide-react";
import { useState } from "react";

import { MegaLogo } from "@/components/logos/MegaLogo";
import { Modal } from "@/components/Modal";
import { connectionsApi } from "@/lib/api/ConnectionsApiCalls";

interface MegaModalProps {
  open: boolean;
  initialFolder: string;
  onClose: () => void;
  onUpdated: () => void;
}

export function MegaModal({ open, initialFolder, onClose, onUpdated }: MegaModalProps) {
  const [error, setError] = useState<string | null>(null);

  const form = useForm({
    defaultValues: {
      email: "",
      password: "",
      secondFactorCode: "",
      megaFolder: initialFolder || "/Obsidian",
    },
    onSubmit: async ({ value }) => {
      setError(null);
      const res = await connectionsApi.linkMega({
        email: value.email.trim(),
        password: value.password,
        secondFactorCode: value.secondFactorCode.trim() || undefined,
        megaFolder: value.megaFolder.trim() || "/Obsidian",
      });

      if (!res.status) {
        setError(Array.isArray(res.message) ? res.message.join(", ") : res.message);
        return;
      }

      form.reset();
      onUpdated();
      onClose();
    },
  });

  return (
    <Modal open={open} onClose={onClose}>
      <div className="card-head">
        <span style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
          <MegaLogo />
          <strong>Vincular Mega Sync</strong>
        </span>
        <button type="button" className="btn" onClick={onClose} aria-label="Cerrar">
          <X size={15} />
        </button>
      </div>

      {error && <div className="error-banner">{error}</div>}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
        style={{ display: "flex", flexDirection: "column", gap: "14px" }}
      >
        <form.Field name="email">
          {(field) => (
            <div className="field">
              <label htmlFor="mega-email">Correo de Mega</label>
              <input
                id="mega-email"
                className="input"
                type="email"
                required
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="tu@correo.com"
              />
            </div>
          )}
        </form.Field>

        <form.Field name="password">
          {(field) => (
            <div className="field">
              <label htmlFor="mega-pass">Contraseña de Mega</label>
              <input
                id="mega-pass"
                className="input"
                type="password"
                required
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="••••••••"
              />
            </div>
          )}
        </form.Field>

        <form.Field name="secondFactorCode">
          {(field) => (
            <div className="field">
              <label htmlFor="mega-2fa">Código 2FA (opcional)</label>
              <input
                id="mega-2fa"
                className="input mono"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder="123456"
              />
            </div>
          )}
        </form.Field>

        <form.Field name="megaFolder">
          {(field) => (
            <div className="field">
              <label htmlFor="mega-folder">Carpeta destino</label>
              <input
                id="mega-folder"
                className="input mono"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
              />
            </div>
          )}
        </form.Field>

        <p className="microcopy">Tus credenciales se usan una sola vez para iniciar sesión; ni tu correo ni tu contraseña se guardan.</p>

        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
              {isSubmitting ? "Vinculando..." : "Vincular Mega"}
            </button>
          )}
        </form.Subscribe>
      </form>
    </Modal>
  );
}
