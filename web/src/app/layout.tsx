import type { Metadata } from "next";
import { JetBrains_Mono, Schibsted_Grotesk } from "next/font/google";
import type { ReactNode } from "react";

import "./globals.css";

const schibsted = Schibsted_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
});

export const metadata: Metadata = {
  title: "Dorothy Bot — Asistente Obsidian",
  description: "Convierte videos y carruseles en notas estructuradas para Obsidian.",
  icons: {
    icon: "/Dorothy.png",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es" data-theme="light" className={`${schibsted.variable} ${jetbrainsMono.variable}`}>
      <body>
        <div className="ambient" />
        {children}
      </body>
    </html>
  );
}
