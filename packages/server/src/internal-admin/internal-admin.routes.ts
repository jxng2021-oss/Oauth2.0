import { Router } from "express";
import type { Request, Response, NextFunction } from "express";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireInternalAdmin, requirePermission } from "../middleware/admin-permission.middleware.js";
import { internalAdminUsersController } from "./users.controller.js";
import { internalAdminApplicationsController } from "./applications.controller.js";
import { internalAdminWorkspacesController } from "./workspaces.controller.js";
import { internalAdminAuditController } from "./audit.controller.js";
import { internalAdminSessionsController } from "./sessions.controller.js";
import { internalAdminSigningKeysController } from "./signing-keys.controller.js";
import { internalAdminApiKeysController } from "./api-keys.controller.js";
import { internalAdminEmailsController } from "./emails.controller.js";
import { internalAdminSystemController } from "./system.controller.js";
import { internalAdminAdministratorsController } from "./administrators.controller.js";
import { internalAdminPlansController } from "./plans.controller.js";
import { permissionService } from "../admin-rbac/permission.service.js";
import { adminAuditService } from "../admin-rbac/admin-audit.service.js";

export const internalAdminRoutes = Router();

// Every route below requires a valid dashboard session AND at least one internal AdminRole.
// Per instructions.md, this is a completely separate authorization domain from
// developer/workspace permissions — never gate these routes on User.role.
internalAdminRoutes.use(authenticate, requireInternalAdmin);

// Bootstrap endpoint the Admin app calls once per session to learn the current admin's
// permissions/roles and to record an ADMIN_LOGIN event.
internalAdminRoutes.get("/me", async (req: Request, res: Response, next: NextFunction) => {
    try {
        const [roles, permissions] = await Promise.all([
            permissionService.getUserAdminRoles(req.user!.id),
            permissionService.getUserPermissionNames(req.user!.id),
        ]);

        await adminAuditService.logAdminEvent({
            event: "ADMIN_LOGIN",
            actorId: req.user!.id,
            ip: req.ip,
            userAgent: req.get("User-Agent"),
        });

        res.json({ roles, permissions: Array.from(permissions) });
    } catch (err) {
        next(err);
    }
});

// Dashboard / analytics / system
internalAdminRoutes.get(
    "/stats",
    requirePermission("authcore.analytics.read"),
    internalAdminSystemController.getDashboardStats
);
internalAdminRoutes.get(
    "/stats/trends",
    requirePermission("authcore.analytics.read"),
    internalAdminSystemController.getDashboardTrends
);
internalAdminRoutes.get(
    "/analytics",
    requirePermission("authcore.analytics.read"),
    internalAdminSystemController.getAnalytics
);
internalAdminRoutes.get(
    "/jobs",
    requirePermission("authcore.jobs.read"),
    internalAdminSystemController.getBackgroundJobs
);
internalAdminRoutes.get(
    "/system-health",
    requirePermission("authcore.system.read"),
    internalAdminSystemController.getSystemHealth
);
internalAdminRoutes.get(
    "/settings",
    requirePermission("authcore.system.read"),
    internalAdminSystemController.getSettings
);

// Users
internalAdminRoutes.get("/users", requirePermission("authcore.users.read"), internalAdminUsersController.list);
internalAdminRoutes.get("/users/:id", requirePermission("authcore.users.read"), internalAdminUsersController.getDetail);
internalAdminRoutes.post(
    "/users/:id/suspend",
    requirePermission("authcore.users.suspend"),
    internalAdminUsersController.suspend
);
internalAdminRoutes.post(
    "/users/:id/unsuspend",
    requirePermission("authcore.users.suspend"),
    internalAdminUsersController.unsuspend
);
internalAdminRoutes.delete(
    "/users/:id",
    requirePermission("authcore.users.delete"),
    internalAdminUsersController.remove
);
internalAdminRoutes.post(
    "/users/:id/force-password-reset",
    requirePermission("authcore.users.update"),
    internalAdminUsersController.forcePasswordReset
);
internalAdminRoutes.post(
    "/users/:id/require-email-verification",
    requirePermission("authcore.users.update"),
    internalAdminUsersController.requireEmailVerification
);
internalAdminRoutes.post(
    "/users/:id/revoke-sessions",
    requirePermission("authcore.sessions.revoke"),
    internalAdminUsersController.revokeSessions
);

// Applications
internalAdminRoutes.get(
    "/applications",
    requirePermission("authcore.applications.read"),
    internalAdminApplicationsController.list
);
internalAdminRoutes.get(
    "/applications/:id",
    requirePermission("authcore.applications.read"),
    internalAdminApplicationsController.getDetail
);
internalAdminRoutes.post(
    "/applications/:id/disable",
    requirePermission("authcore.applications.update"),
    internalAdminApplicationsController.disable
);
internalAdminRoutes.post(
    "/applications/:id/enable",
    requirePermission("authcore.applications.update"),
    internalAdminApplicationsController.enable
);
internalAdminRoutes.delete(
    "/applications/:id",
    requirePermission("authcore.applications.delete"),
    internalAdminApplicationsController.remove
);

// OAuth Clients
internalAdminRoutes.get(
    "/oauth-clients",
    requirePermission("authcore.oauth_clients.read"),
    internalAdminApplicationsController.listOAuthClients
);
internalAdminRoutes.get(
    "/oauth-clients/:id",
    requirePermission("authcore.oauth_clients.read"),
    internalAdminApplicationsController.getOAuthClientDetail
);
internalAdminRoutes.post(
    "/oauth-clients/:id/disable",
    requirePermission("authcore.oauth_clients.update"),
    internalAdminApplicationsController.disableOAuthClient
);
internalAdminRoutes.post(
    "/oauth-clients/:id/enable",
    requirePermission("authcore.oauth_clients.update"),
    internalAdminApplicationsController.enableOAuthClient
);
internalAdminRoutes.post(
    "/oauth-clients/:id/refresh-rotation",
    requirePermission("authcore.oauth_clients.update"),
    internalAdminApplicationsController.setOAuthClientRefreshRotation
);
internalAdminRoutes.post(
    "/oauth-clients/:id/pkce",
    requirePermission("authcore.oauth_clients.update"),
    internalAdminApplicationsController.setOAuthClientPkceRequired
);
internalAdminRoutes.delete(
    "/oauth-clients/:id",
    requirePermission("authcore.oauth_clients.delete"),
    internalAdminApplicationsController.removeOAuthClient
);

// Workspaces
internalAdminRoutes.get(
    "/workspaces",
    requirePermission("authcore.workspaces.read"),
    internalAdminWorkspacesController.list
);
internalAdminRoutes.get(
    "/workspaces/:id",
    requirePermission("authcore.workspaces.read"),
    internalAdminWorkspacesController.getDetail
);
internalAdminRoutes.delete(
    "/workspaces/:id",
    requirePermission("authcore.workspaces.delete"),
    internalAdminWorkspacesController.remove
);

// Audit logs / security events
internalAdminRoutes.get(
    "/audit-logs",
    requirePermission("authcore.audit_logs.read"),
    internalAdminAuditController.listAuditLogs
);
internalAdminRoutes.get(
    "/admin-audit-logs",
    requirePermission("authcore.audit_logs.read"),
    internalAdminAuditController.listAdminAuditLogs
);
internalAdminRoutes.get(
    "/security-events",
    requirePermission("authcore.security.read"),
    internalAdminAuditController.listSecurityEvents
);

// Sessions
internalAdminRoutes.get("/sessions", requirePermission("authcore.sessions.read"), internalAdminSessionsController.list);
internalAdminRoutes.delete(
    "/sessions/:id",
    requirePermission("authcore.sessions.revoke"),
    internalAdminSessionsController.revoke
);

// Signing keys
internalAdminRoutes.get(
    "/signing-keys",
    requirePermission("authcore.signing_keys.read"),
    internalAdminSigningKeysController.list
);
internalAdminRoutes.post(
    "/signing-keys/rotate-all",
    requirePermission("authcore.signing_keys.rotate"),
    internalAdminSigningKeysController.rotateAll
);
internalAdminRoutes.post(
    "/signing-keys/:oauthClientId/rotate",
    requirePermission("authcore.signing_keys.rotate"),
    internalAdminSigningKeysController.rotateOne
);
// Emergency hard-revocation (Finding OAUTH-09, Ticket SEC-019) — gated by its own dedicated
// permission, distinct from .rotate, given the immediate/irreversible blast radius.
internalAdminRoutes.post(
    "/signing-keys/:kid/revoke",
    requirePermission("authcore.signing_keys.revoke"),
    internalAdminSigningKeysController.revokeOne
);

// API keys
internalAdminRoutes.get(
    "/api-keys",
    requirePermission("authcore.api_keys.manage"),
    internalAdminApiKeysController.list
);
internalAdminRoutes.post(
    "/api-keys/:id/revoke",
    requirePermission("authcore.api_keys.manage"),
    internalAdminApiKeysController.revoke
);

// Emails
internalAdminRoutes.get("/emails", requirePermission("authcore.email.send"), internalAdminEmailsController.listRecent);
internalAdminRoutes.post("/emails/send", requirePermission("authcore.email.send"), internalAdminEmailsController.send);

// Administrators (roles/permissions/assignments)
internalAdminRoutes.get(
    "/administrators",
    requirePermission("authcore.admins.read"),
    internalAdminAdministratorsController.list
);
internalAdminRoutes.get(
    "/administrators/roles",
    requirePermission("authcore.admins.read"),
    internalAdminAdministratorsController.listRoles
);
internalAdminRoutes.get(
    "/administrators/permissions",
    requirePermission("authcore.admins.read"),
    internalAdminAdministratorsController.listPermissions
);
internalAdminRoutes.post(
    "/administrators/roles/assign",
    requirePermission("authcore.admins.manage"),
    internalAdminAdministratorsController.assignRole
);
internalAdminRoutes.delete(
    "/administrators/:userId/roles/:roleId",
    requirePermission("authcore.admins.manage"),
    internalAdminAdministratorsController.removeRole
);

// Plans (authcore-console /upgrade page pricing/limits/features)
internalAdminRoutes.get("/plans", requirePermission("authcore.billing.read"), internalAdminPlansController.list);
internalAdminRoutes.put(
    "/plans/:id",
    requirePermission("authcore.billing.manage"),
    internalAdminPlansController.update
);
