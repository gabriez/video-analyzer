import { Router } from "express";

import { InternalController, type InternalControllerDeps } from "../controllers/internalController.js";
import { requireInternalServiceKey } from "../middleware/auth.js";

export interface InternalRoutesDeps extends InternalControllerDeps {
  internalServiceKey: string;
}

export function createInternalRouter(deps: InternalRoutesDeps): Router {
  const router = Router();
  const internalAuth = requireInternalServiceKey(deps.internalServiceKey);
  const controller = new InternalController(deps);

  router.post("/auth/telegram/verify", internalAuth, controller.verifyTelegram);
  router.post("/links/ingest", internalAuth, controller.ingestLink);
  router.post("/notes/query", internalAuth, controller.queryNotes);

  return router;
}
