import { Router } from "express";
import { applicationController } from "./application.controller.js";
import { applicationAggregatesController } from "./application-aggregates.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireWorkspace } from "../middleware/workspace.middleware.js";
import { requireApplication } from "../middleware/application.middleware.js";
import { requireInternalAdmin } from "../middleware/admin-permission.middleware.js";
import { rateLimitByUser } from "../middleware/rate-limit.middleware.js";
import { applicationUsersRoutes } from "./application-users.routes.js";
import { permissionRoutes } from "../identity/permission.routes.js";
import { roleRoutes } from "../identity/role.routes.js";
import { groupRoutes } from "../identity/group.routes.js";

export const applicationRoutes = Router();

// Per-application sub-resources
applicationRoutes.use("/:id/users", applicationUsersRoutes);
applicationRoutes.use("/:id/permissions", permissionRoutes);
applicationRoutes.use("/:id/roles", roleRoutes);
applicationRoutes.use("/:id/groups", groupRoutes);

// Aggregate views across every OAuth client belonging to this application — read-only;
// mutations stay on the existing /clients/:id/{sessions,keys,api-keys,webhooks} endpoints.
applicationRoutes.get("/:id/sessions", authenticate, requireApplication, applicationAggregatesController.sessions);
applicationRoutes.get(
    "/:id/signing-keys",
    authenticate,
    requireApplication,
    applicationAggregatesController.signingKeys
);
applicationRoutes.get("/:id/api-keys", authenticate, requireApplication, applicationAggregatesController.apiKeys);
applicationRoutes.get("/:id/webhooks", authenticate, requireApplication, applicationAggregatesController.webhooks);
applicationRoutes.get(
    "/:id/security-stats",
    authenticate,
    requireApplication,
    applicationAggregatesController.securityStats
);

applicationRoutes.post("/", authenticate, requireWorkspace, rateLimitByUser("api"), applicationController.register);
applicationRoutes.get("/mine", authenticate, requireWorkspace, applicationController.listMine);
applicationRoutes.get("/:id", authenticate, applicationController.getOne);
applicationRoutes.put("/:id", authenticate, rateLimitByUser("api"), applicationController.update);
applicationRoutes.delete("/:id", authenticate, applicationController.deactivate);
applicationRoutes.delete("/:id/purge", authenticate, applicationController.permanentlyDelete);
applicationRoutes.post("/:id/activate", authenticate, applicationController.activate);

applicationRoutes.get("/:id/oauth-clients", authenticate, requireApplication, applicationController.listOAuthClients);
applicationRoutes.post(
    "/:id/oauth-clients",
    authenticate,
    requireApplication,
    rateLimitByUser("api"),
    applicationController.createOAuthClient
);

applicationRoutes.get(
    "/:id/oauth-providers",
    authenticate,
    requireApplication,
    applicationController.listOAuthProviders
);
applicationRoutes.put(
    "/:id/oauth-providers/:provider",
    authenticate,
    requireApplication,
    rateLimitByUser("api"),
    applicationController.upsertOAuthProvider
);
applicationRoutes.delete(
    "/:id/oauth-providers/:provider",
    authenticate,
    requireApplication,
    applicationController.removeOAuthProvider
);

// Admin
applicationRoutes.get("/", authenticate, requireInternalAdmin, applicationController.listAll);
