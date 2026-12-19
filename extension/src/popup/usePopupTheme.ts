import { useEffect, useState } from "react";

export type PopupTheme = "light" | "dark";

const THEME_STORAGE_KEY = "dorothy-theme";

function readInitialTheme(): PopupTheme {
  if (typeof window === "undefined") {
    return "light";
  }
  const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
  return saved === "dark" ? "dark" : "light";
}

export function usePopupTheme() {
  const [theme, setTheme] = useState<PopupTheme>("light");

  useEffect(() => {
    const initial = readInitialTheme();
    setTheme(initial);
    document.documentElement.setAttribute("data-theme", initial);
  }, []);

  function toggleTheme() {
    const next: PopupTheme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  }

  return { theme, toggleTheme };
}
