import { Router } from "express";
import type { DataSource } from "typeorm";

import { LinksController, type LinksRagDeps } from "../controllers/linksController.js";
import { requireUserAuth } from "../middleware/auth.js";

export function createLinksRouter(dataSource: DataSource, jwtSecret: string, ragDeps?: LinksRagDeps): Router {
  const router = Router();
  const userAuth = requireUserAuth(jwtSecret);
  const controller = new LinksController(dataSource, ragDeps);

  router.post("/ingest-video", userAuth, controller.ingestVideo);
  router.post("/query", userAuth, controller.query);
  router.post("/:id/retry", userAuth, controller.retry);
  router.get("/", userAuth, controller.list);
  router.get("/:id", userAuth, controller.getById);

  return router;
}
