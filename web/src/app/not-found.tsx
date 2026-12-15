import Link from "next/link";

export default function NotFound() {
  return (
    <section className="auth-shell">
      <div className="auth-card" style={{ textAlign: "center" }}>
        <h1>Página no encontrada</h1>
        <p className="subtitle">El documento o ruta que buscas no existe en tu bóveda.</p>
        <Link href="/" className="btn btn-primary">
          Volver a la bóveda
        </Link>
      </div>
    </section>
  );
}
