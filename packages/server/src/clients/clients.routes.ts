import { Router } from "express";
import { clientController } from "./client.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireInternalAdmin } from "../middleware/admin-permission.middleware.js";
import { rateLimitByUser } from "../middleware/rate-limit.middleware.js";
import { keyRoutes } from "../keys/keys.routes.js";
import { webhookRoutes } from "../webhooks/webhooks.routes.js";
import { apiKeyRoutes } from "../api-keys/api-keys.routes.js";
import { clientSessionsRoutes } from "./client-sessions.routes.js";

export const clientRoutes = Router();

// OAuth-Client-scoped sub-resources — each of these routers reads req.params.id (the
// OAuthClient id) via mergeParams and enforces its own ownership check internally. `users`
// moved to /applications/:id/users (consent is Application-scoped now — see
// applications/application-users.routes.ts).
clientRoutes.use("/:id/keys", keyRoutes);
clientRoutes.use("/:id/webhooks", webhookRoutes);
clientRoutes.use("/:id/api-keys", apiKeyRoutes);
clientRoutes.use("/:id/sessions", clientSessionsRoutes);

// Authenticated (owner) — OAuthClient CRUD only. Creation happens via
// POST /applications (the default client) or POST /applications/:id/oauth-clients
// (additional platforms), not here.
clientRoutes.get("/:id", authenticate, clientController.getOne);
clientRoutes.put("/:id", authenticate, rateLimitByUser("api"), clientController.update);
clientRoutes.post("/:id/rotate-secret", authenticate, rateLimitByUser("sensitive"), clientController.rotateSecret);
clientRoutes.delete("/:id", authenticate, clientController.deleteOne);

// Admin
clientRoutes.get("/", authenticate, requireInternalAdmin, clientController.listAll);
