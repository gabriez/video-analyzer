import type { BatchIngestResponse, ExtensionTokenResponse, LoginResponse } from "../types";

export type ApiErrorCode = "config_error" | "network_error" | "http_error";

export class ApiError extends Error {
  readonly status: number | null;
  readonly code: ApiErrorCode;
  readonly retryAfterSeconds?: number;

  constructor(message: string, options: { status: number | null; code: ApiErrorCode; retryAfterSeconds?: number }) {
    super(message);
    this.name = "ApiError";
    this.status = options.status;
    this.code = options.code;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

/**
 * Parses a Retry-After HTTP header into integer seconds.
 */
export function parseRetryAfterSeconds(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;

  if (/^\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isNaN(parsedDate)) return undefined;
  const deltaMs = parsedDate - Date.now();
  return Math.max(0, Math.ceil(deltaMs / 1000));
}

/**
 * Returns the build-time hardcoded backend API base URL with no trailing slash.
 * Throws ApiError if missing or invalid.
 */
export function getApiBaseUrl(): string {
  const raw = process.env.PLASMO_PUBLIC_API_BASE_URL?.trim() ?? "";
  if (!raw) {
    throw new ApiError("PLASMO_PUBLIC_API_BASE_URL is not configured", {
      status: null,
      code: "config_error",
    });
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ApiError(`Invalid PLASMO_PUBLIC_API_BASE_URL: ${raw}`, {
      status: null,
      code: "config_error",
    });
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ApiError(`Unsupported PLASMO_PUBLIC_API_BASE_URL protocol: ${parsed.protocol}`, {
      status: null,
      code: "config_error",
    });
  }

  return raw.replace(/\/+$/, "");
}

async function requestJson<T>(path: string, init: RequestInit): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${path}`;

  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (err) {
    throw new ApiError(err instanceof Error ? err.message : "Network request failed", {
      status: null,
      code: "network_error",
    });
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const serverMessage =
      typeof payload === "object" && payload !== null && "error" in payload && typeof (payload as { error: unknown }).error === "string"
        ? (payload as { error: string }).error
        : `Request failed with status ${response.status}`;

    const retryAfterSeconds = response.status === 429 ? parseRetryAfterSeconds(response.headers.get("Retry-After")) : undefined;

    throw new ApiError(serverMessage, {
      status: response.status,
      code: "http_error",
      retryAfterSeconds,
    });
  }

  return payload as T;
}

/**
 * Authenticates with email/password against Video Analyzer and returns a login JWT.
 */
export async function login(email: string, password: string): Promise<LoginResponse> {
  return requestJson<LoginResponse>("/api/v1/auth/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });
}

/**
 * Exchanges a standard login JWT for a long-lived extension token.
 */
export async function issueExtensionToken(loginJwt: string): Promise<ExtensionTokenResponse> {
  return requestJson<ExtensionTokenResponse>("/api/v1/auth/extension-token", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${loginJwt}`,
    },
  });
}

/**
 * Submits a batch of scraped post URLs for deduplicated ingestion.
 */
export async function ingestBatch(authToken: string, urls: string[]): Promise<BatchIngestResponse> {
  return requestJson<BatchIngestResponse>("/api/v1/links/ingest-batch", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ urls }),
  });
}
