import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";

import type { AuthenticatedRequest } from "../../middleware/auth.js";
import { createUserRateLimitMiddleware } from "../../middleware/rateLimit.js";

function createMocks(userId?: string) {
  const req = (userId ? { userId } : {}) as unknown as AuthenticatedRequest & Request;
  const headers: Record<string, string> = {};
  const res = {
    setHeader: vi.fn((key: string, value: string) => {
      headers[key] = value;
      return res;
    }),
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;
  return { req, res, next, headers };
}

describe("createUserRateLimitMiddleware", () => {
  it("returns 401 when req.userId is missing", () => {
    const middleware = createUserRateLimitMiddleware({ maxRequests: 2, windowMs: 60_000 });
    const { req, res, next } = createMocks();

    middleware(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: "Unauthorized" });
    expect(next).not.toHaveBeenCalled();
  });

  it("allows requests up to maxRequests and returns 429 with Retry-After on overflow", () => {
    let currentTime = 1_000_000;
    const middleware = createUserRateLimitMiddleware({
      maxRequests: 2,
      windowMs: 60_000,
      now: () => currentTime,
    });

    const r1 = createMocks("user-1");
    middleware(r1.req, r1.res, r1.next);
    expect(r1.next).toHaveBeenCalledTimes(1);

    currentTime += 10_000;
    const r2 = createMocks("user-1");
    middleware(r2.req, r2.res, r2.next);
    expect(r2.next).toHaveBeenCalledTimes(1);

    currentTime += 5_000;
    const r3 = createMocks("user-1");
    middleware(r3.req, r3.res, r3.next);
    expect(r3.next).not.toHaveBeenCalled();
    expect(r3.res.status).toHaveBeenCalledWith(429);
    // Oldest hit was at 1_000_000, window is 60_000, now is 1_015_000 -> 45s remaining
    expect(r3.headers["Retry-After"]).toBe("45");
    expect(r3.res.json).toHaveBeenCalledWith({ error: "Too many requests", retryAfter: 45 });
  });

  it("resets after the sliding window expires", () => {
    let currentTime = 1_000_000;
    const middleware = createUserRateLimitMiddleware({
      maxRequests: 1,
      windowMs: 60_000,
      now: () => currentTime,
    });

    const r1 = createMocks("user-1");
    middleware(r1.req, r1.res, r1.next);
    expect(r1.next).toHaveBeenCalledTimes(1);

    const blocked = createMocks("user-1");
    middleware(blocked.req, blocked.res, blocked.next);
    expect(blocked.res.status).toHaveBeenCalledWith(429);

    currentTime += 60_000;
    const allowedAgain = createMocks("user-1");
    middleware(allowedAgain.req, allowedAgain.res, allowedAgain.next);
    expect(allowedAgain.next).toHaveBeenCalledTimes(1);
    expect(allowedAgain.res.status).not.toHaveBeenCalled();
  });

  it("isolates rate limit counters per userId", () => {
    const currentTime = 1_000_000;
    const middleware = createUserRateLimitMiddleware({
      maxRequests: 1,
      windowMs: 60_000,
      now: () => currentTime,
    });

    const u1a = createMocks("user-1");
    middleware(u1a.req, u1a.res, u1a.next);
    expect(u1a.next).toHaveBeenCalledTimes(1);

    const u1b = createMocks("user-1");
    middleware(u1b.req, u1b.res, u1b.next);
    expect(u1b.res.status).toHaveBeenCalledWith(429);

    const u2 = createMocks("user-2");
    middleware(u2.req, u2.res, u2.next);
    expect(u2.next).toHaveBeenCalledTimes(1);
    expect(u2.res.status).not.toHaveBeenCalled();
  });
});
