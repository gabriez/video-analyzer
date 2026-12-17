export const routes = {
  home: "/",
  chat: "/chat",
  login: "/login",
  register: "/register",
  settings: "/settings",
  noteDetail: (id: string) => `/notes/${encodeURIComponent(id)}`,
} as const;

export const API_ROUTES = {
  auth: {
    login: "/v1/auth/login",
    register: "/v1/auth/register",
  },
  links: {
    list: "/v1/links",
    detail: (id: string) => `/v1/links/${encodeURIComponent(id)}`,
    ingestVideo: "/v1/links/ingest-video",
    query: "/v1/links/query",
    retry: (id: string) => `/v1/links/${encodeURIComponent(id)}/retry`,
  },
  connections: {
    status: "/v1/connections",
    githubAuthUrl: "/v1/connections/github/auth-url",
    githubRepo: "/v1/connections/github/repo",
    mega: "/v1/connections/mega",
    telegramToken: "/v1/connections/telegram/token",
  },
} as const;

export const STORAGE_KEYS = {
  authToken: "va_auth_token",
  theme: "va_theme",
  sidebarCollapsed: "va_sidebar_collapsed",
} as const;
