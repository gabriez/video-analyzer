import crypto from "node:crypto";
import type { Request, Response } from "express";
import type { DataSource } from "typeorm";
import { z } from "zod";

import { UserRepository } from "../database/repositories/UserRepository.js";
import { type AuthenticatedRequest, signUserToken } from "../middleware/auth.js";

export const DEFAULT_EXTENSION_TOKEN_TTL_SECONDS = 2_592_000;

const credentialsSchema = z.object({
  email: z.string().email().trim().toLowerCase(),
  password: z.string().min(8).max(128),
});

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) return false;

  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (actual.length !== expected.length) return false;

  return crypto.timingSafeEqual(actual, expected);
}

/**
 * Handles user registration and login with injected SQLite database and JWT secret.
 */
export class AuthController {
  private readonly userRepo: UserRepository;

  constructor(
    dataSource: DataSource,
    private readonly jwtSecret: string,
    private readonly extensionTokenTtlSeconds: number = DEFAULT_EXTENSION_TOKEN_TTL_SECONDS,
  ) {
    this.userRepo = new UserRepository(dataSource);
  }

  register = async (req: Request, res: Response): Promise<void> => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid email or password (min 8 chars)" });
      return;
    }

    const existing = await this.userRepo.findByEmail(parsed.data.email);
    if (existing) {
      res.status(409).json({ error: "Email already registered" });
      return;
    }

    const userId = crypto.randomUUID();
    const passwordHash = hashPassword(parsed.data.password);

    await this.userRepo.createUser({ id: userId, email: parsed.data.email, passwordHash });

    const token = signUserToken(userId, this.jwtSecret);
    res.status(201).json({
      token,
      user: { id: userId, email: parsed.data.email },
    });
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid email or password" });
      return;
    }

    const user = await this.userRepo.findByEmail(parsed.data.email);

    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: "Invalid credentials" });
      return;
    }

    const token = signUserToken(user.id, this.jwtSecret);
    res.status(200).json({
      token,
      user: { id: user.id, email: user.email },
    });
  };

  issueExtensionToken = (req: Request, res: Response): void => {
    const userId = (req as AuthenticatedRequest).userId;
    if (!userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const token = signUserToken(userId, this.jwtSecret, this.extensionTokenTtlSeconds);
    res.status(200).json({
      token,
      expiresIn: this.extensionTokenTtlSeconds,
    });
  };
}
