export type LinkStatus = "queued" | "processing" | "completed" | "failed";

export interface AuthSession {
  token: string;
  user: {
    id: string;
    email: string;
  };
}

export interface AuthCredentialsDto {
  email: string;
  password: string;
}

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

export interface ListLinksQueryParams {
  page?: number;
  limit?: number;
  platform?: string;
  category?: string;
  status?: string;
  search?: string;
}

export interface RagSourceChunk {
  chunk_id: number;
  link_id: string;
  title: string | null;
  canonical_url: string;
  section_title: string;
  chunk_text: string;
  rrf_score: number;
}

export interface QueryNotesResponse {
  answer: string;
  sources: RagSourceChunk[];
}
