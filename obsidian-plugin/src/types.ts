export type LinkStatus = "queued" | "processing" | "completed" | "failed";

export interface SyncedLinkRecord {
  updatedAt: string;
  filePath: string;
}

export interface VideoAnalyzerSettings {
  backendUrl: string;
  email: string;
  jwtToken: string;
  targetFolder: string;
  autoSyncIntervalMinutes: number;
  syncedLinks: Record<string, SyncedLinkRecord>;
}

export const DEFAULT_SETTINGS: VideoAnalyzerSettings = {
  backendUrl: "http://localhost:3000",
  email: "",
  jwtToken: "",
  targetFolder: "Video Analyzer",
  autoSyncIntervalMinutes: 0,
  syncedLinks: {},
};

export interface AnalyzedLinkSummary {
  id: string;
  platform: string;
  canonical_url: string;
  creator: string | null;
  title: string | null;
  category: string | null;
  tags_json: string | null;
  summary_tldr: string | null;
  status: LinkStatus;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface NoteChunk {
  id: number;
  section_title: string;
  chunk_text: string;
}

export interface AnalyzedLinkDetail {
  link: AnalyzedLinkSummary & {
    user_query?: string | null;
  };
  chunks: NoteChunk[];
  markdown_preview: string;
}

export interface PaginatedLinksResponse {
  items: AnalyzedLinkSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    has_more?: boolean;
    next_cursor?: string | null;
  };
}

export interface LoginResponse {
  token: string;
  user: {
    id: string;
    email: string;
  };
}
