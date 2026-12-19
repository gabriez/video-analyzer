export type InstagramPostType = "p" | "reel" | "tv";

export type BatchIngestItemStatus = "queued" | "deduplicated" | "invalid" | "error";

export interface BatchIngestResult {
  url: string;
  status: BatchIngestItemStatus;
  link_id?: string;
  deduplicated?: boolean;
  error?: string;
}

export interface BatchIngestResponse {
  results: BatchIngestResult[];
  queuedCount: number;
  deduplicatedCount: number;
  failedCount: number;
  allDeduplicated: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
}

export interface LoginResponse {
  token: string;
  user: AuthUser;
}

export interface ExtensionTokenResponse {
  token: string;
  expiresIn: number;
}

export interface ScrapedPost {
  shortcode: string;
  type: InstagramPostType;
  url: string;
}

export type AuthIssue = "login_required" | "challenge";

export interface AuthState {
  authToken: string | null;
  userEmail: string | null;
}

export interface ExtensionConfig {
  instagramUsername: string;
  autoSyncEnabled: boolean;
  syncIntervalMinutes: number;
}

export type LastSyncStatus = "idle" | "ok" | "partial" | "auth_required" | "challenge" | "rate_limited" | "unauthorized" | "error";

export interface LastSyncResult {
  status: LastSyncStatus;
  finishedAt: string;
  queuedCount: number;
  deduplicatedCount: number;
  failedCount: number;
  message?: string;
  retryAfterSeconds?: number;
}

export interface SyncState {
  lastSyncAt: string | null;
  syncLockUntil: number | null;
  lastSyncResult: LastSyncResult | null;
}

export interface CheckAuthMessage {
  type: "CHECK_AUTH";
}

export interface CheckAuthResponse {
  loggedIn: boolean;
  issue: AuthIssue | null;
}

export interface StopScrapeMessage {
  type: "STOP_SCRAPE";
}

export interface ScrapeSavedBatchesMessage {
  type: "SCRAPE_SAVED_BATCHES";
  batchSize?: number;
  maxBatches?: number;
  maxEmptyScrolls?: number;
}

export type ScrapeStopReason =
  | "all_deduplicated"
  | "max_batches"
  | "empty_scrolls"
  | "auth_required"
  | "challenge"
  | "stopped"
  | "rate_limited"
  | "unauthorized"
  | "worker_error";

export interface ScrapeSavedBatchesResponse {
  status: "done" | "auth_required" | "challenge" | "stopped" | "rate_limited" | "unauthorized" | "error";
  stopReason: ScrapeStopReason;
  batchesSent: number;
  urlsSubmitted: number;
  queuedCount: number;
  deduplicatedCount: number;
  failedCount: number;
  error?: string;
  retryAfterSeconds?: number;
}

export interface IngestScrapedBatchMessage {
  type: "INGEST_SCRAPED_BATCH";
  urls: string[];
}

export interface IngestScrapedBatchResponse {
  ok: boolean;
  stop: boolean;
  response?: BatchIngestResponse;
  errorStatus?: number;
  error?: string;
  retryAfterSeconds?: number;
}

export type ContentScriptMessage = CheckAuthMessage | StopScrapeMessage | ScrapeSavedBatchesMessage;
