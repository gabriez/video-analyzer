"use client";

import { Moon, Sun } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

import { useThemeToggle } from "@/components/AppShell";
import { authApi } from "@/lib/api/AuthApiCalls";

export default function LoginPage() {
  const router = useRouter();
  const { theme, toggleTheme } = useThemeToggle();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const res = await authApi.login({ email, password });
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
          <h1>Bienvenido de vuelta</h1>
          <p className="subtitle">Convierte videos y carruseles en notas claras, listas para revisar en tu bóveda.</p>
        </div>

        <div className="segmented" role="tablist">
          <Link href="/login" className="seg-btn active">
            Iniciar sesión
          </Link>
          <Link href="/register" className="seg-btn">
            Crear cuenta
          </Link>
        </div>

        {error && <div className="error-banner">{error}</div>}

        <div className="field">
          <label htmlFor="login-email">Correo electrónico</label>
          <input
            id="login-email"
            className="input"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tu@correo.com"
          />
        </div>

        <div className="field">
          <label htmlFor="login-password">Contraseña</label>
          <input
            id="login-password"
            className="input"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
        </div>

        <button type="submit" className="btn btn-primary" disabled={loading}>
          {loading ? "Entrando..." : "Entrar a mi bóveda"}
        </button>
      </form>
    </section>
  );
}
