import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { type Request, type Response, Router } from "express";
import { z } from "zod";

import { signUserToken } from "../middleware/auth.js";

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

export function createUserAuthRouter(db: Database.Database, jwtSecret: string): Router {
  const router = Router();

  router.post("/register", (req: Request, res: Response) => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid email or password (min 8 chars)" });
      return;
    }

    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(parsed.data.email) as { id: string } | undefined;
    if (existing) {
      res.status(409).json({ error: "Email already registered" });
      return;
    }

    const userId = crypto.randomUUID();
    const passwordHash = hashPassword(parsed.data.password);

    db.prepare("INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)").run(userId, parsed.data.email, passwordHash);

    const token = signUserToken(userId, jwtSecret);
    res.status(201).json({
      token,
      user: { id: userId, email: parsed.data.email },
    });
  });

  router.post("/login", (req: Request, res: Response) => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid email or password" });
      return;
    }

    const user = db.prepare("SELECT id, email, password_hash FROM users WHERE email = ?").get(parsed.data.email) as
      | { id: string; email: string; password_hash: string }
      | undefined;

    if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
      res.status(401).json({ error: "Invalid credentials" });
      return;
    }

    const token = signUserToken(user.id, jwtSecret);
    res.status(200).json({
      token,
      user: { id: user.id, email: user.email },
    });
  });

  return router;
}
