"use client";

import { Menu } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";

import { IngestModal } from "@/components/IngestModal";
import { Sidebar } from "@/components/Sidebar";
import { useTheme } from "@/hooks/useTheme";
import { authApi } from "@/lib/api/AuthApiCalls";
import { getStoredToken } from "@/lib/api/client";
import { routes, STORAGE_KEYS } from "@/shared/constants";

interface AppShellProps {
  children: ReactNode;
  onIngested?: () => void;
}

export function AppShell({ children, onIngested }: AppShellProps) {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [ready, setReady] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [ingestOpen, setIngestOpen] = useState(false);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      router.replace(routes.login);
      return;
    }
    const savedCollapsed = window.localStorage.getItem(STORAGE_KEYS.sidebarCollapsed);
    if (savedCollapsed === "true") {
      setCollapsed(true);
    }
    setReady(true);
  }, [router]);

  function handleToggleCollapse() {
    const next = !collapsed;
    setCollapsed(next);
    window.localStorage.setItem(STORAGE_KEYS.sidebarCollapsed, String(next));
  }

  function handleLogout() {
    authApi.logout();
    router.push(routes.login);
  }

  if (!ready) {
    return null;
  }

  return (
    <div className="app-shell">
      <Sidebar
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        theme={theme}
        onToggleCollapse={handleToggleCollapse}
        onCloseMobile={() => setMobileOpen(false)}
        onToggleTheme={toggleTheme}
        onOpenIngest={() => setIngestOpen(true)}
        onLogout={handleLogout}
      />

      <div className="content-column">
        <header className="mobile-header">
          <button type="button" className="icon-btn" onClick={() => setMobileOpen(true)} aria-label="Abrir menú">
            <Menu size={20} />
          </button>
          <div className="brand">
            <span className="brand-orb" />
            <span>Video Analyzer</span>
          </div>
        </header>

        <main className="main-area">{children}</main>
      </div>

      <IngestModal open={ingestOpen} onClose={() => setIngestOpen(false)} onIngested={onIngested} />
    </div>
  );
}
