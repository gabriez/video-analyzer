import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";

import { type AuthenticatedRequest, createAuthMiddleware, requireInternalServiceKey, requireUserAuth, signUserToken } from "../../middleware/auth.js";

function mockRequestResponse(headers: Record<string, string | string[]> = {}) {
  const req = {
    headers,
  } as unknown as Request;

  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;

  const next = vi.fn() as unknown as NextFunction;

  return { req, res, next };
}

describe("Static Bearer Authentication Middleware", () => {
  const EXPECTED_TOKEN = "test-secret-token-12345";
  const authMiddleware = createAuthMiddleware(EXPECTED_TOKEN);

  it("should return 401 when Authorization header is missing", () => {
    const { req, res, next } = mockRequestResponse();
    authMiddleware(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Unauthorized" });
    expect(next).not.toHaveBeenCalled();
  });

  it("should return 401 when token format is not Bearer", () => {
    const { req, res, next } = mockRequestResponse({ authorization: "Basic dXNlcjpwYXNz" });
    authMiddleware(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("should return 401 when token does not match EXPECTED_TOKEN", () => {
    const { req, res, next } = mockRequestResponse({ authorization: "Bearer wrong-token" });
    authMiddleware(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("should call next() when valid Bearer token is provided", () => {
    const { req, res, next } = mockRequestResponse({ authorization: `Bearer ${EXPECTED_TOKEN}` });
    authMiddleware(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });
});

describe("requireInternalServiceKey Middleware", () => {
  const EXPECTED_KEY = "internal-n8n-key-999";
  const middleware = requireInternalServiceKey(EXPECTED_KEY);

  it("should return 401 when X-Internal-Service-Key header is missing", () => {
    const { req, res, next } = mockRequestResponse();
    middleware(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Unauthorized" });
    expect(next).not.toHaveBeenCalled();
  });

  it("should return 401 when X-Internal-Service-Key is invalid", () => {
    const { req, res, next } = mockRequestResponse({ "x-internal-service-key": "wrong-key" });
    middleware(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("should call next() when X-Internal-Service-Key matches", () => {
    const { req, res, next } = mockRequestResponse({ "x-internal-service-key": EXPECTED_KEY });
    middleware(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalled();
  });
});

describe("requireUserAuth Middleware", () => {
  const JWT_SECRET = "super-secret-jwt-key";
  const middleware = requireUserAuth(JWT_SECRET);

  it("should return 401 when Authorization header is missing", () => {
    const { req, res, next } = mockRequestResponse();
    middleware(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("should return 401 when JWT signature is invalid or signed with wrong secret", () => {
    const token = signUserToken("user-123", "wrong-secret");
    const { req, res, next } = mockRequestResponse({ authorization: `Bearer ${token}` });
    middleware(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("should return 401 when JWT is expired", () => {
    const expiredToken = signUserToken("user-123", JWT_SECRET, -10);
    const { req, res, next } = mockRequestResponse({ authorization: `Bearer ${expiredToken}` });
    middleware(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("should attach req.userId and call next() for a valid JWT", () => {
    const token = signUserToken("user-123", JWT_SECRET, 3600);
    const { req, res, next } = mockRequestResponse({ authorization: `Bearer ${token}` });
    middleware(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect((req as AuthenticatedRequest).userId).toBe("user-123");
  });
});
