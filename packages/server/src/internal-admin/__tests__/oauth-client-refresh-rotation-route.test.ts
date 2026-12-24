import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding OAUTH-03 / Ticket SEC-040
 * (docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Confirms POST /internal-admin/oauth-clients/:id/refresh-rotation — the new admin-only
 * replacement for the previously self-service, unaudited refreshRotationEnabled toggle — is
 * gated behind authcore.oauth_clients.update, requires a non-empty justification, and always
 * logs an OAUTH_CLIENT_REFRESH_ROTATION_UPDATED AdminAuditLog event on success.
 */

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, _res: any, next: any) => {
        req.user = { id: req.header("x-test-user-id") ?? "admin-1", role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../admin-rbac/permission.service.js", () => ({
    permissionService: {
        isInternalAdmin: vi.fn().mockResolvedValue(true),
        hasPermission: vi.fn(),
    },
}));

vi.mock("../applications.service.js", () => ({
    internalAdminApplicationsService: {
        setOAuthClientRefreshRotation: vi.fn(),
    },
}));

vi.mock("../../admin-rbac/admin-audit.service.js", () => ({
    adminAuditService: { logAdminEvent: vi.fn() },
}));

import { internalAdminRoutes } from "../internal-admin.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { permissionService } from "../../admin-rbac/permission.service.js";
import { internalAdminApplicationsService } from "../applications.service.js";
import { adminAuditService } from "../../admin-rbac/admin-audit.service.js";

const ADMIN_ID = "admin-1";
const OAUTH_CLIENT_ID = "oauth-client-1";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/internal-admin", internalAdminRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("POST /internal-admin/oauth-clients/:id/refresh-rotation (SEC-040 / OAUTH-03)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (permissionService.isInternalAdmin as any).mockResolvedValue(true);
    });

    it("rejects an admin who lacks the authcore.oauth_clients.update permission", async () => {
        (permissionService.hasPermission as any).mockResolvedValue(false);

        const res = await request(buildApp())
            .post(`/internal-admin/oauth-clients/${OAUTH_CLIENT_ID}/refresh-rotation`)
            .set("x-test-user-id", ADMIN_ID)
            .send({ refreshRotationEnabled: false, reason: "legacy client compatibility" });

        expect(res.status).toBe(403);
        expect(internalAdminApplicationsService.setOAuthClientRefreshRotation).not.toHaveBeenCalled();
    });

    it("rejects a request with no reason", async () => {
        (permissionService.hasPermission as any).mockResolvedValue(true);

        const res = await request(buildApp())
            .post(`/internal-admin/oauth-clients/${OAUTH_CLIENT_ID}/refresh-rotation`)
            .set("x-test-user-id", ADMIN_ID)
            .send({ refreshRotationEnabled: false });

        expect(res.status).toBe(400);
        expect(internalAdminApplicationsService.setOAuthClientRefreshRotation).not.toHaveBeenCalled();
    });

    it("an admin holding the permission and supplying a reason can change the setting, and it is always logged", async () => {
        (permissionService.hasPermission as any).mockResolvedValue(true);
        (internalAdminApplicationsService.setOAuthClientRefreshRotation as any).mockResolvedValue({
            id: OAUTH_CLIENT_ID,
            refreshRotationEnabled: false,
        });

        const res = await request(buildApp())
            .post(`/internal-admin/oauth-clients/${OAUTH_CLIENT_ID}/refresh-rotation`)
            .set("x-test-user-id", ADMIN_ID)
            .send({ refreshRotationEnabled: false, reason: "legacy client compatibility, ticket JIRA-123" });

        expect(res.status).toBe(200);
        expect(internalAdminApplicationsService.setOAuthClientRefreshRotation).toHaveBeenCalledWith(
            OAUTH_CLIENT_ID,
            false
        );
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "OAUTH_CLIENT_REFRESH_ROTATION_UPDATED",
                actorId: ADMIN_ID,
                targetResourceType: "OAUTH_CLIENT",
                targetResourceId: OAUTH_CLIENT_ID,
                metadata: expect.objectContaining({
                    refreshRotationEnabled: false,
                    reason: "legacy client compatibility, ticket JIRA-123",
                }),
            })
        );
    });
});
