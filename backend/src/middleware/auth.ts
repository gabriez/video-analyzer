import crypto from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";

import { logger as defaultLogger } from "../logger.js";
import type { Logger } from "../types/logger.js";
import type { RequestWithLogger } from "./requestLogger.js";

export interface AuthenticatedRequest extends Request {
  userId?: string;
}

export interface UserTokenPayload {
  sub: string;
  iat: number;
  exp: number;
}

/**
 * Validates a provided token against an expected token in constant time.
 * Handles length mismatches deterministically to mitigate timing side-channel attacks.
 */
export function isTokenValid(provided: string, expected: string): boolean {
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);

  if (providedBuffer.length !== expectedBuffer.length) {
    // Constant-time dummy comparison to prevent short-circuit timing leaks
    crypto.timingSafeEqual(expectedBuffer, expectedBuffer);
    return false;
  }

  return crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

/**
 * Signs an HS256 JWT for portal user sessions using Node's built-in crypto.
 */
export function signUserToken(userId: string, secret: string, expiresInSeconds = 86_400): string {
  if (!userId || !secret) {
    throw new Error("signUserToken requires non-empty userId and secret");
  }
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: userId, iat: now, exp: now + expiresInSeconds })).toString("base64url");
  const signingInput = `${header}.${payload}`;
  const signature = crypto.createHmac("sha256", secret).update(signingInput).digest("base64url");

  return `${signingInput}.${signature}`;
}

/**
 * Verifies an HS256 JWT signature and expiration. Throws on invalid or expired tokens.
 */
export function verifyUserToken(token: string, secret: string): UserTokenPayload {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed JWT");
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  if (!headerB64 || !payloadB64 || !signatureB64) {
    throw new Error("Malformed JWT");
  }

  const signingInput = `${headerB64}.${payloadB64}`;
  const expectedSig = crypto.createHmac("sha256", secret).update(signingInput).digest("base64url");

  if (!isTokenValid(signatureB64, expectedSig)) {
    throw new Error("Invalid JWT signature");
  }

  const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as Partial<UserTokenPayload>;
  if (typeof parsed.sub !== "string" || parsed.sub.length === 0 || typeof parsed.exp !== "number" || typeof parsed.iat !== "number") {
    throw new Error("Invalid JWT payload");
  }

  const now = Math.floor(Date.now() / 1000);
  if (parsed.exp <= now) {
    throw new Error("JWT expired");
  }

  return parsed as UserTokenPayload;
}

/**
 * Creates an Express middleware that validates incoming requests against
 * a static Bearer token.
 */
export function createAuthMiddleware(expectedToken: string, logger: Logger = defaultLogger): RequestHandler {
  if (!expectedToken || expectedToken.trim().length === 0) {
    throw new Error("createAuthMiddleware requires a non-empty expectedToken string");
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    const reqLogger = (req as RequestWithLogger).logger ?? logger;

    if (!authHeader) {
      reqLogger.warn(
        {
          path: req.originalUrl || req.url,
          ip: req.ip,
        },
        "Unauthorized request: missing Authorization header",
      );
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const match = authHeader.match(/^bearer\s+(\S+)$/i);
    if (!match?.[1]) {
      reqLogger.warn(
        {
          path: req.originalUrl || req.url,
          ip: req.ip,
        },
        "Unauthorized request: malformed Authorization header",
      );
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const token = match[1];
    if (!isTokenValid(token, expectedToken)) {
      reqLogger.warn(
        {
          path: req.originalUrl || req.url,
          ip: req.ip,
        },
        "Unauthorized request: invalid Bearer token",
      );
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    next();
  };
}

/**
 * Express middleware validating internal service-to-service calls via `X-Internal-Service-Key`.
 */
export function requireInternalServiceKey(expectedKey: string, logger: Logger = defaultLogger): RequestHandler {
  if (!expectedKey || expectedKey.trim().length === 0) {
    throw new Error("requireInternalServiceKey requires a non-empty expectedKey string");
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    const rawHeader = req.headers["x-internal-service-key"];
    const providedKey = Array.isArray(rawHeader) ? undefined : rawHeader;
    const reqLogger = (req as RequestWithLogger).logger ?? logger;

    if (!providedKey || !isTokenValid(providedKey, expectedKey)) {
      reqLogger.warn(
        {
          path: req.originalUrl || req.url,
          ip: req.ip,
        },
        "Unauthorized internal service request",
      );
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    next();
  };
}

/**
 * Express middleware validating web portal user JWT Bearer tokens and attaching `req.userId`.
 */
export function requireUserAuth(jwtSecret: string, logger: Logger = defaultLogger): RequestHandler {
  if (!jwtSecret || jwtSecret.trim().length === 0) {
    throw new Error("requireUserAuth requires a non-empty jwtSecret string");
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    const reqLogger = (req as RequestWithLogger).logger ?? logger;

    const match = authHeader?.match(/^bearer\s+(\S+)$/i);
    if (!match?.[1]) {
      reqLogger.warn(
        {
          path: req.originalUrl || req.url,
          ip: req.ip,
        },
        "Unauthorized user request: missing or malformed Bearer token",
      );
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    try {
      const payload = verifyUserToken(match[1], jwtSecret);
      (req as AuthenticatedRequest).userId = payload.sub;
      next();
    } catch {
      reqLogger.warn(
        {
          path: req.originalUrl || req.url,
          ip: req.ip,
        },
        "Unauthorized user request: invalid or expired token",
      );
      res.status(401).json({ error: "Unauthorized" });
    }
  };
}
