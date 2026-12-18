"use client";

import { useForm } from "@tanstack/react-form";
import { Moon, Sun } from "lucide-react";
import { motion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useTheme } from "@/hooks/useTheme";
import { authApi } from "@/lib/api/AuthApiCalls";
import { routes } from "@/shared/constants";

interface AuthFormCardProps {
  mode: "login" | "register";
}

export function AuthFormCard({ mode }: AuthFormCardProps) {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [error, setError] = useState<string | null>(null);
  const isRegister = mode === "register";

  const form = useForm({
    defaultValues: {
      email: "",
      password: "",
      confirmPassword: "",
    },
    onSubmit: async ({ value }) => {
      setError(null);
      if (isRegister) {
        if (value.password.length < 8) {
          setError("La contraseña debe tener al menos 8 caracteres.");
          return;
        }
        if (value.password !== value.confirmPassword) {
          setError("Las contraseñas no coinciden.");
          return;
        }
      }

      const res = isRegister
        ? await authApi.register({ email: value.email, password: value.password })
        : await authApi.login({ email: value.email, password: value.password });

      if (!res.status) {
        setError(Array.isArray(res.message) ? res.message.join(", ") : res.message);
        return;
      }

      router.push(routes.home);
    },
  });

  return (
    <section className="auth-shell">
      <button type="button" className="btn auth-theme-float" onClick={toggleTheme}>
        {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        {theme === "dark" ? "Modo claro" : "Modo oscuro"}
      </button>

      <motion.form
        className="auth-card"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <div className="auth-header">
          <Image src="/Dorothy.png" alt="Dorothy Bot" width={52} height={52} className="mb-3 rounded-2xl object-contain" />
          <span className="auth-pill">Dorothy Bot · Asistente para Obsidian</span>
          <h1>{isRegister ? "Crea tu bóveda" : "Bienvenido de vuelta"}</h1>
          <p className="subtitle">Convierte videos y carruseles en notas claras, listas para revisar en tu bóveda.</p>
        </div>

        <nav className="segmented" aria-label="Modo de autenticación">
          <Link href={routes.login} aria-current={!isRegister ? "page" : undefined} className={`seg-btn ${!isRegister ? "active" : ""}`}>
            Iniciar sesión
          </Link>
          <Link href={routes.register} aria-current={isRegister ? "page" : undefined} className={`seg-btn ${isRegister ? "active" : ""}`}>
            Crear cuenta
          </Link>
        </nav>

        {error && (
          <div className="error-banner" role="alert">
            {error}
          </div>
        )}

        <form.Field name="email">
          {(field) => (
            <div className="field">
              <label htmlFor="auth-email">Correo electrónico</label>
              <input
                id="auth-email"
                className="input"
                type="email"
                autoComplete="email"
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
              <label htmlFor="auth-password">Contraseña</label>
              <input
                id="auth-password"
                className="input"
                type="password"
                autoComplete={isRegister ? "new-password" : "current-password"}
                required
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
                placeholder={isRegister ? "Mínimo 8 caracteres" : "••••••••"}
              />
            </div>
          )}
        </form.Field>

        {isRegister && (
          <form.Field name="confirmPassword">
            {(field) => (
              <div className="field">
                <label htmlFor="auth-confirm">Confirmar contraseña</label>
                <input
                  id="auth-confirm"
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder="Repite tu contraseña"
                />
              </div>
            )}
          </form.Field>
        )}

        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
              {isSubmitting ? (isRegister ? "Creando cuenta..." : "Entrando...") : isRegister ? "Crear cuenta" : "Entrar a mi bóveda"}
            </button>
          )}
        </form.Subscribe>
      </motion.form>
    </section>
  );
}
