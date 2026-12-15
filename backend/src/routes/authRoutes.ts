import type Database from "better-sqlite3";
import { Router } from "express";

import { AuthController } from "../controllers/authController.js";

export function createUserAuthRouter(db: Database.Database, jwtSecret: string): Router {
  const router = Router();
  const controller = new AuthController(db, jwtSecret);

  router.post("/register", controller.register);
  router.post("/login", controller.login);

  return router;
}
