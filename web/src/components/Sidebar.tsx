"use client";

import { BookOpen, LogOut, MessageSquare, Moon, PanelLeftClose, PanelLeftOpen, Plus, Settings, Sun, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { routes } from "@/shared/constants";

interface SidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  theme: "light" | "dark";
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onToggleTheme: () => void;
  onOpenIngest: () => void;
  onLogout: () => void;
}

export function Sidebar({ collapsed, mobileOpen, theme, onToggleCollapse, onCloseMobile, onToggleTheme, onOpenIngest, onLogout }: SidebarProps) {
  const pathname = usePathname();

  const content = (isMobile: boolean) => (
    <div className="sidebar-inner">
      <div className="sidebar-top">
        <div className="brand">
          <span className="brand-orb" />
          {(!collapsed || isMobile) && <span>Dorothy</span>}
        </div>
        {isMobile ? (
          <button type="button" className="icon-btn" onClick={onCloseMobile} aria-label="Cerrar menú">
            <X size={16} />
          </button>
        ) : (
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Expandir barra lateral" : "Contraer barra lateral"}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        )}
      </div>

      <button
        type="button"
        className="btn btn-primary"
        onClick={() => {
          onCloseMobile();
          onOpenIngest();
        }}
        title="Analizar enlace"
      >
        <Plus size={16} />
        {(!collapsed || isMobile) && <span>Analizar enlace</span>}
      </button>

      <div className="nav-group">
        {(!collapsed || isMobile) && <span className="nav-label">Espacio</span>}
        <Link href={routes.home} onClick={onCloseMobile} className={`nav-item ${pathname === routes.home ? "active" : ""}`} title="Bóveda">
          <BookOpen size={16} />
          {(!collapsed || isMobile) && <span>Bóveda</span>}
        </Link>
        <Link
          href={routes.chat}
          onClick={onCloseMobile}
          className={`nav-item ${pathname === routes.chat ? "active" : ""}`}
          title="Consultar a Dorothy"
        >
          <MessageSquare size={16} />
          {(!collapsed || isMobile) && <span>Consultar a Dorothy</span>}
        </Link>
      </div>

      <div className="sidebar-footer">
        <Link
          href={routes.settings}
          onClick={onCloseMobile}
          className={`nav-item ${pathname === routes.settings ? "active" : ""}`}
          title="Configuración"
        >
          <Settings size={15} />
          {(!collapsed || isMobile) && <span>Configuración</span>}
        </Link>
        <button type="button" className="btn" onClick={onToggleTheme} title="Cambiar tema">
          {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
          {(!collapsed || isMobile) && <span>{theme === "dark" ? "Modo claro" : "Modo oscuro"}</span>}
        </button>
        <button type="button" className="btn" onClick={onLogout} title="Cerrar sesión">
          <LogOut size={15} />
          {(!collapsed || isMobile) && <span>Cerrar sesión</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <motion.aside
        className="sidebar sidebar-desktop"
        aria-label="Navegación Obsidian"
        animate={{ width: collapsed ? 76 : 248 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      >
        {content(false)}
      </motion.aside>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            className="mobile-drawer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onCloseMobile}
          >
            <motion.aside
              className="sidebar sidebar-mobile"
              aria-label="Menú móvil"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
            >
              {content(true)}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
