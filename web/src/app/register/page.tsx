"use client";

import { Moon, Sun } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

import { useThemeToggle } from "@/components/AppShell";
import { authApi } from "@/lib/api/AuthApiCalls";

export default function RegisterPage() {
  const router = useRouter();
  const { theme, toggleTheme } = useThemeToggle();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError("La contraseña debe tener al menos 8 caracteres.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Las contraseñas no coinciden.");
      return;
    }

    setLoading(true);
    const res = await authApi.register({ email, password });
    setLoading(false);

    if (!res.status) {
      setError(Array.isArray(res.message) ? res.message.join(", ") : res.message);
      return;
    }

    router.push("/");
  }

  return (
    <section className="auth-shell">
      <button type="button" className="btn auth-theme-float" onClick={toggleTheme}>
        {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        {theme === "dark" ? "Modo claro" : "Modo oscuro"}
      </button>

      <form className="auth-card" onSubmit={handleSubmit}>
        <div className="auth-header">
          <span className="auth-pill">
            <span className="pulse-dot" />
            Asistente para Obsidian
          </span>
          <h1>Crea tu bóveda</h1>
          <p className="subtitle">Convierte videos y carruseles en notas claras, listas para revisar en tu bóveda.</p>
        </div>

        <div className="segmented" role="tablist">
          <Link href="/login" className="seg-btn">
            Iniciar sesión
          </Link>
          <Link href="/register" className="seg-btn active">
            Crear cuenta
          </Link>
        </div>

        {error && <div className="error-banner">{error}</div>}

        <div className="field">
          <label htmlFor="reg-email">Correo electrónico</label>
          <input
            id="reg-email"
            className="input"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tu@correo.com"
          />
        </div>

        <div className="field">
          <label htmlFor="reg-password">Contraseña</label>
          <input
            id="reg-password"
            className="input"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mínimo 8 caracteres"
          />
        </div>

        <div className="field">
          <label htmlFor="reg-confirm">Confirmar contraseña</label>
          <input
            id="reg-confirm"
            className="input"
            type="password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repite tu contraseña"
          />
        </div>

        <button type="submit" className="btn btn-primary" disabled={loading}>
          {loading ? "Creando cuenta..." : "Crear cuenta"}
        </button>
      </form>
    </section>
  );
}
