import { Router } from "express";
import type { DataSource } from "typeorm";

import { AuthController } from "../controllers/authController.js";

export function createUserAuthRouter(dataSource: DataSource, jwtSecret: string): Router {
  const router = Router();
  const controller = new AuthController(dataSource, jwtSecret);

  router.post("/register", controller.register);
  router.post("/login", controller.login);

  return router;
}
