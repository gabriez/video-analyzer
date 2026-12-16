import { type RequestUrlParam, type RequestUrlResponse, requestUrl } from "obsidian";

import type { AnalyzedLinkDetail, LoginResponse, PaginatedLinksResponse } from "../types";

export type RequestUrlFn = (request: RequestUrlParam | string) => Promise<RequestUrlResponse>;

export class BackendApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "BackendApiError";
  }
}

export class BackendAuthError extends BackendApiError {
  constructor(message = "Authentication failed or session expired. Please sign in again.") {
    super(message, 401);
    this.name = "BackendAuthError";
  }
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "");
}

function extractErrorMessage(response: RequestUrlResponse, fallback: string): string {
  try {
    const body = response.json as { error?: string; message?: string } | undefined;
    if (body?.error) return body.error;
    if (body?.message) return body.message;
  } catch {
    // Ignore non-JSON error bodies
  }
  return fallback;
}

/**
 * HTTP client for the Video Analyzer backend using Obsidian's CORS-free `requestUrl`.
 */
export class BackendClient {
  constructor(private readonly requestFn: RequestUrlFn = requestUrl) {}

  async login(backendUrl: string, email: string, password: string): Promise<LoginResponse> {
    const base = normalizeBaseUrl(backendUrl);
    const response = await this.requestFn({
      url: `${base}/api/v1/auth/login`,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim(), password }),
      throw: false,
    });

    if (response.status === 401) {
      throw new BackendAuthError(extractErrorMessage(response, "Invalid email or password"));
    }
    if (response.status < 200 || response.status >= 300) {
      throw new BackendApiError(extractErrorMessage(response, `Login failed (${response.status})`), response.status);
    }

    return response.json as LoginResponse;
  }

  async listCompletedLinks(backendUrl: string, jwtToken: string, page = 1, limit = 50, cursor?: string | null): Promise<PaginatedLinksResponse> {
    const base = normalizeBaseUrl(backendUrl);
    const params = new URLSearchParams({
      status: "completed",
      limit: String(limit),
    });
    if (cursor) {
      params.set("cursor", cursor);
    } else {
      params.set("page", String(page));
    }

    const url = `${base}/api/v1/links?${params.toString()}`;
    const response = await this.requestFn({
      url,
      method: "GET",
      headers: {
        Authorization: `Bearer ${jwtToken}`,
      },
      throw: false,
    });

    if (response.status === 401) {
      throw new BackendAuthError();
    }
    if (response.status < 200 || response.status >= 300) {
      throw new BackendApiError(extractErrorMessage(response, `Failed to list links (${response.status})`), response.status);
    }

    return response.json as PaginatedLinksResponse;
  }

  async getLinkDetail(backendUrl: string, jwtToken: string, id: string): Promise<AnalyzedLinkDetail> {
    const base = normalizeBaseUrl(backendUrl);
    const response = await this.requestFn({
      url: `${base}/api/v1/links/${encodeURIComponent(id)}`,
      method: "GET",
      headers: {
        Authorization: `Bearer ${jwtToken}`,
      },
      throw: false,
    });

    if (response.status === 401) {
      throw new BackendAuthError();
    }
    if (response.status < 200 || response.status >= 300) {
      throw new BackendApiError(extractErrorMessage(response, `Failed to load link ${id} (${response.status})`), response.status);
    }

    return response.json as AnalyzedLinkDetail;
  }
}
