"use client";

import { useForm } from "@tanstack/react-form";
import { X } from "lucide-react";
import { useState } from "react";

import { GitHubLogo } from "@/components/logos/GitHubLogo";
import { Modal } from "@/components/Modal";
import { connectionsApi } from "@/lib/api/ConnectionsApiCalls";

interface GitHubModalProps {
  open: boolean;
  connected: boolean;
  initialRepo: string | null;
  onClose: () => void;
  onUpdated: () => void;
}

export function GitHubModal({ open, connected, initialRepo, onClose, onUpdated }: GitHubModalProps) {
  const [error, setError] = useState<string | null>(null);
  const [connectingOAuth, setConnectingOAuth] = useState(false);

  const form = useForm({
    defaultValues: {
      repo: initialRepo ?? "",
    },
    onSubmit: async ({ value }) => {
      setError(null);
      const res = await connectionsApi.setGitHubRepo(value.repo.trim());
      if (!res.status) {
        setError(Array.isArray(res.message) ? res.message.join(", ") : res.message);
        return;
      }
      onUpdated();
      onClose();
    },
  });

  async function handleOAuthConnect() {
    setError(null);
    setConnectingOAuth(true);
    const res = await connectionsApi.getGitHubAuthUrl();
    setConnectingOAuth(false);
    if (!res.status || !res.data?.url) {
      setError(Array.isArray(res.message) ? res.message.join(", ") : res.message);
      return;
    }
    window.location.href = res.data.url;
  }

  return (
    <Modal open={open} onClose={onClose}>
      <div className="card-head">
        <span style={{ display: "inline-flex", alignItems: "center", gap: "10px" }}>
          <GitHubLogo />
          <strong>Configurar GitHub</strong>
        </span>
        <button type="button" className="btn" onClick={onClose} aria-label="Cerrar">
          <X size={15} />
        </button>
      </div>

      {error && <div className="error-banner">{error}</div>}

      {!connected ? (
        <>
          <p className="subtitle">Autoriza el acceso a tu cuenta de GitHub para guardar tus notas Markdown en tu bóveda.</p>
          <button type="button" className="btn btn-primary" disabled={connectingOAuth} onClick={handleOAuthConnect}>
            {connectingOAuth ? "Redirigiendo..." : "Conectar con GitHub"}
          </button>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
          style={{ display: "flex", flexDirection: "column", gap: "14px" }}
        >
          <form.Field name="repo">
            {(field) => (
              <div className="field">
                <label htmlFor="gh-repo">Repositorio destino (owner/repo)</label>
                <input
                  id="gh-repo"
                  className="input mono"
                  required
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder="usuario/obsidian-vault"
                />
              </div>
            )}
          </form.Field>

          <form.Subscribe selector={(state) => state.isSubmitting}>
            {(isSubmitting) => (
              <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
                {isSubmitting ? "Guardando..." : "Guardar repositorio"}
              </button>
            )}
          </form.Subscribe>
        </form>
      )}
    </Modal>
  );
}
