export const routes = {
  home: "/",
  login: "/login",
  register: "/register",
  settings: "/settings",
  noteDetail: (id: string) => `/notes/${encodeURIComponent(id)}`,
} as const;

export const API_ROUTES = {
  auth: {
    login: "/auth/login",
    register: "/auth/register",
  },
  links: {
    list: "/links",
    detail: (id: string) => `/links/${encodeURIComponent(id)}`,
    ingestVideo: "/links/ingest-video",
  },
  connections: {
    status: "/connections",
    githubAuthUrl: "/connections/github/auth-url",
    githubRepo: "/connections/github/repo",
    mega: "/connections/mega",
    telegramToken: "/connections/telegram/token",
  },
} as const;

export const STORAGE_KEYS = {
  authToken: "va_auth_token",
  theme: "va_theme",
  sidebarCollapsed: "va_sidebar_collapsed",
} as const;
