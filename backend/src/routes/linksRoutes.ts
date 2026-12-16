import type Database from "better-sqlite3";
import { Router } from "express";

import { LinksController } from "../controllers/linksController.js";
import { requireUserAuth } from "../middleware/auth.js";

export function createLinksRouter(db: Database.Database, jwtSecret: string): Router {
  const router = Router();
  const userAuth = requireUserAuth(jwtSecret);
  const controller = new LinksController(db);

  router.post("/ingest-video", userAuth, controller.ingestVideo);
  router.post("/:id/retry", userAuth, controller.retry);
  router.get("/", userAuth, controller.list);
  router.get("/:id", userAuth, controller.getById);

  return router;
}
