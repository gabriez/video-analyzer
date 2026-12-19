import type { NextFunction, Request, RequestHandler, Response } from "express";

import type { AuthenticatedRequest } from "./auth.js";

export const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 10;
export const DEFAULT_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

export interface RateLimitOptions {
  maxRequests?: number;
  windowMs?: number;
  now?: () => number;
}

/**
 * Creates an in-memory sliding-window rate limiter keyed by authenticated `req.userId`.
 * Uses no background timers so it cannot leak open handles in tests.
 */
export function createUserRateLimitMiddleware(options: RateLimitOptions = {}): RequestHandler {
  const maxRequests = options.maxRequests ?? DEFAULT_RATE_LIMIT_MAX_REQUESTS;
  const windowMs = options.windowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS;
  const now = options.now ?? Date.now;

  if (!Number.isInteger(maxRequests) || maxRequests <= 0) {
    throw new Error("createUserRateLimitMiddleware requires a positive integer maxRequests");
  }
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new Error("createUserRateLimitMiddleware requires a positive windowMs");
  }

  const hitsByUser = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const currentTime = now();
    const cutoff = currentTime - windowMs;
    const existing = hitsByUser.get(userId) ?? [];
    const activeHits = existing.filter((timestamp) => timestamp > cutoff);

    if (activeHits.length >= maxRequests) {
      const oldestInWindow = activeHits[0] ?? currentTime;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldestInWindow + windowMs - currentTime) / 1000));
      hitsByUser.set(userId, activeHits);
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.status(429).json({
        error: "Too many requests",
        retryAfter: retryAfterSeconds,
      });
      return;
    }

    activeHits.push(currentTime);
    hitsByUser.set(userId, activeHits);
    next();
  };
}
