import { Router } from "express";
import { applicationController } from "./application.controller";
import { applicationAggregatesController } from "./application-aggregates.controller";
import { authenticate, requireAdmin } from "../middleware/auth.middleware";
import { requireWorkspace } from "../middleware/workspace.middleware";
import { requireApplication } from "../middleware/application.middleware";
import { rateLimitByUser } from "../middleware/rate-limit.middleware";
import { applicationUsersRoutes } from "./application-users.routes";
import { permissionRoutes } from "../identity/permission.routes";
import { roleRoutes } from "../identity/role.routes";
import { groupRoutes } from "../identity/group.routes";

export const applicationRoutes = Router();

// Per-application sub-resources
applicationRoutes.use("/:id/users", applicationUsersRoutes);
applicationRoutes.use("/:id/permissions", permissionRoutes);
applicationRoutes.use("/:id/roles", roleRoutes);
applicationRoutes.use("/:id/groups", groupRoutes);

// Aggregate views across every OAuth client belonging to this application — read-only;
// mutations stay on the existing /clients/:id/{sessions,keys,api-keys,webhooks} endpoints.
applicationRoutes.get("/:id/sessions", authenticate, requireApplication, applicationAggregatesController.sessions);
applicationRoutes.get("/:id/signing-keys", authenticate, requireApplication, applicationAggregatesController.signingKeys);
applicationRoutes.get("/:id/api-keys", authenticate, requireApplication, applicationAggregatesController.apiKeys);
applicationRoutes.get("/:id/webhooks", authenticate, requireApplication, applicationAggregatesController.webhooks);
applicationRoutes.get("/:id/security-stats", authenticate, requireApplication, applicationAggregatesController.securityStats);

applicationRoutes.post("/", authenticate, requireWorkspace, rateLimitByUser("api"), applicationController.register);
applicationRoutes.get("/mine", authenticate, requireWorkspace, applicationController.listMine);
applicationRoutes.get("/:id", authenticate, applicationController.getOne);
applicationRoutes.put("/:id", authenticate, rateLimitByUser("api"), applicationController.update);
applicationRoutes.delete("/:id", authenticate, applicationController.deactivate);
applicationRoutes.delete("/:id/purge", authenticate, applicationController.permanentlyDelete);
applicationRoutes.post("/:id/activate", authenticate, applicationController.activate);

applicationRoutes.get("/:id/oauth-clients", authenticate, applicationController.listOAuthClients);
applicationRoutes.post("/:id/oauth-clients", authenticate, rateLimitByUser("api"), applicationController.createOAuthClient);

applicationRoutes.get("/:id/oauth-providers", authenticate, applicationController.listOAuthProviders);
applicationRoutes.put("/:id/oauth-providers/:provider", authenticate, rateLimitByUser("api"), applicationController.upsertOAuthProvider);
applicationRoutes.delete("/:id/oauth-providers/:provider", authenticate, applicationController.removeOAuthProvider);

// Admin
applicationRoutes.get("/", authenticate, requireAdmin, applicationController.listAll);
