import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, getApiBaseUrl, ingestBatch, issueExtensionToken, login, parseRetryAfterSeconds } from "../api/client";

const ORIGINAL_ENV = process.env.PLASMO_PUBLIC_API_BASE_URL;

beforeEach(() => {
  process.env.PLASMO_PUBLIC_API_BASE_URL = "https://api.example.com///";
});

afterEach(() => {
  process.env.PLASMO_PUBLIC_API_BASE_URL = ORIGINAL_ENV;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("getApiBaseUrl", () => {
  it("trims whitespace and strips trailing slashes", () => {
    process.env.PLASMO_PUBLIC_API_BASE_URL = "  http://localhost:3000///  ";
    expect(getApiBaseUrl()).toBe("http://localhost:3000");
  });

  it("throws config_error when PLASMO_PUBLIC_API_BASE_URL is missing or invalid", () => {
    delete process.env.PLASMO_PUBLIC_API_BASE_URL;
    expect(() => getApiBaseUrl()).toThrowError(ApiError);
    try {
      getApiBaseUrl();
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).code).toBe("config_error");
      expect((err as ApiError).status).toBeNull();
    }

    process.env.PLASMO_PUBLIC_API_BASE_URL = "ftp://invalid.example.com";
    expect(() => getApiBaseUrl()).toThrow("Unsupported PLASMO_PUBLIC_API_BASE_URL protocol");
  });
});

describe("parseRetryAfterSeconds", () => {
  it("parses integer second values and returns undefined for empty/invalid values", () => {
    expect(parseRetryAfterSeconds("120")).toBe(120);
    expect(parseRetryAfterSeconds(" 45 ")).toBe(45);
    expect(parseRetryAfterSeconds(null)).toBeUndefined();
    expect(parseRetryAfterSeconds("not-a-date")).toBeUndefined();
  });
});

describe("API client", () => {
  it("logs in via POST /api/v1/auth/login", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ token: "login-jwt", user: { id: "u1", email: "user@example.com" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await login("user@example.com", "password123");
    expect(result).toEqual({ token: "login-jwt", user: { id: "u1", email: "user@example.com" } });
    expect(fetchMock).toHaveBeenCalledWith("https://api.example.com/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "user@example.com", password: "password123" }),
    });
  });

  it("exchanges a login JWT via POST /api/v1/auth/extension-token", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ token: "ext-jwt", expiresIn: 2592000 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await issueExtensionToken("login-jwt");
    expect(result).toEqual({ token: "ext-jwt", expiresIn: 2592000 });
    expect(fetchMock).toHaveBeenCalledWith("https://api.example.com/api/v1/auth/extension-token", {
      method: "POST",
      headers: { Authorization: "Bearer login-jwt" },
    });
  });

  it("submits batch ingest URLs and handles both 202 and 200 responses", async () => {
    const queuedPayload = {
      results: [{ url: "https://www.instagram.com/p/A1/", status: "queued", link_id: "l1", deduplicated: false }],
      queuedCount: 1,
      deduplicatedCount: 0,
      failedCount: 0,
      allDeduplicated: false,
    };
    const dedupPayload = {
      results: [{ url: "https://www.instagram.com/p/A1/", status: "deduplicated", link_id: "l1", deduplicated: true }],
      queuedCount: 0,
      deduplicatedCount: 1,
      failedCount: 0,
      allDeduplicated: true,
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(queuedPayload), { status: 202 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(dedupPayload), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await ingestBatch("ext-jwt", ["https://www.instagram.com/p/A1/"])).toEqual(queuedPayload);
    expect(await ingestBatch("ext-jwt", ["https://www.instagram.com/p/A1/"])).toEqual(dedupPayload);
  });

  it("throws typed ApiError on 401 and 429 with Retry-After", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Too many requests" }), {
          status: 429,
          headers: { "Retry-After": "90" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(ingestBatch("expired", ["https://www.instagram.com/p/A1/"])).rejects.toMatchObject({
      name: "ApiError",
      status: 401,
      code: "http_error",
      message: "Unauthorized",
    });

    await expect(ingestBatch("ext-jwt", ["https://www.instagram.com/p/A1/"])).rejects.toMatchObject({
      name: "ApiError",
      status: 429,
      code: "http_error",
      message: "Too many requests",
      retryAfterSeconds: 90,
    });
  });

  it("wraps fetch rejections as network_error ApiError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(ingestBatch("ext-jwt", ["https://www.instagram.com/p/A1/"])).rejects.toMatchObject({
      name: "ApiError",
      status: null,
      code: "network_error",
      message: "Failed to fetch",
    });
  });
});
