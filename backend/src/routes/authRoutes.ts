import { Router } from "express";
import type { DataSource } from "typeorm";

import { AuthController } from "../controllers/authController.js";
import { requireUserAuth } from "../middleware/auth.js";

export function createUserAuthRouter(dataSource: DataSource, jwtSecret: string, extensionTokenTtlSeconds?: number): Router {
  const router = Router();
  const controller = new AuthController(dataSource, jwtSecret, extensionTokenTtlSeconds);

  router.post("/register", controller.register);
  router.post("/login", controller.login);
  router.post("/extension-token", requireUserAuth(jwtSecret), controller.issueExtensionToken);

  return router;
}
