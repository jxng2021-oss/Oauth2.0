import { Router } from "express";
import { clientController } from "./client.controller";
import { authenticate,requireAdmin } from "../middleware/auth.middleware";
import { requireWorkspace } from "../middleware/workspace.middleware";
import { rateLimitByUser } from "../middleware/rate-limit.middleware";
import { keyRoutes } from "../keys/keys.routes";
import { webhookRoutes } from "../webhooks/webhooks.routes";
import { apiKeyRoutes } from "../api-keys/api-keys.routes";
import { clientUsersRoutes } from "./client-users.routes";
import { clientSessionsRoutes } from "./client-sessions.routes";

export const clientRoutes = Router();

// Per-application sub-resources — each of these routers reads req.params.id (the
// client id) via mergeParams and enforces its own ownership check internally.
clientRoutes.use("/:id/keys", keyRoutes);
clientRoutes.use("/:id/webhooks", webhookRoutes);
clientRoutes.use("/:id/api-keys", apiKeyRoutes);
clientRoutes.use("/:id/users", clientUsersRoutes);
clientRoutes.use("/:id/sessions", clientSessionsRoutes);

// Authenticated (owner)
clientRoutes.post("/", authenticate, requireWorkspace, rateLimitByUser("api"), clientController.register);
clientRoutes.get("/mine", authenticate, requireWorkspace, clientController.listMine);
clientRoutes.get("/:id", authenticate, clientController.getOne);
clientRoutes.put("/:id", authenticate, rateLimitByUser("api"), clientController.update);
clientRoutes.post("/:id/rotate-secret", authenticate, rateLimitByUser("sensitive"), clientController.rotateSecret);
clientRoutes.delete("/:id", authenticate, clientController.deactivate);
clientRoutes.delete("/:id/purge", authenticate, clientController.permanentlyDelete);
clientRoutes.post("/:id/activate", authenticate, clientController.activate);

clientRoutes.get("/:id/oauth-providers", authenticate, clientController.listOAuthProviders);
clientRoutes.put("/:id/oauth-providers/:provider", authenticate, rateLimitByUser("api"), clientController.upsertOAuthProvider);
clientRoutes.delete("/:id/oauth-providers/:provider", authenticate, clientController.removeOAuthProvider);

// Admin
clientRoutes.get("/", authenticate, requireAdmin, clientController.listAll);