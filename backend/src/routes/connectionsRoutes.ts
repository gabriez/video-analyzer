import { Router } from "express";

import { ConnectionsController, type ConnectionsControllerDeps } from "../controllers/connectionsController.js";
import { requireUserAuth } from "../middleware/auth.js";

export type ConnectionsRouterDeps = ConnectionsControllerDeps;

export function createConnectionsRouter(deps: ConnectionsRouterDeps): Router {
  const router = Router();
  const userAuth = requireUserAuth(deps.jwtSecret);
  const controller = new ConnectionsController(deps);

  router.get("/", userAuth, controller.getStatus);
  router.get("/github/auth-url", userAuth, controller.getGitHubAuthUrl);
  router.get("/github/callback", controller.handleGitHubCallback);
  router.put("/github/repo", userAuth, controller.setGitHubRepo);
  router.post("/mega", userAuth, controller.linkMega);
  router.post("/telegram/token", userAuth, controller.generateTelegramToken);

  return router;
}
