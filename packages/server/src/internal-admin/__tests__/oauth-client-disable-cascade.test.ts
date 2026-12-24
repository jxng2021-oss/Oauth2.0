import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding SESSION-03 / Ticket SEC-048
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Confirms POST /internal-admin/oauth-clients/:id/disable now calls
 * tokenService.revokeAllTokensForClient and always logs a distinct OAUTH_CLIENT_DISABLED
 * AdminAuditLog event (previously this action had no audit trail at all), including the
 * revocation counts in its metadata and the response body.
 */

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, _res: any, next: any) => {
        req.user = { id: "admin-1", role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../admin-rbac/permission.service.js", () => ({
    permissionService: {
        isInternalAdmin: vi.fn().mockResolvedValue(true),
        hasPermission: vi.fn().mockResolvedValue(true),
    },
}));

vi.mock("../applications.service.js", () => ({
    internalAdminApplicationsService: {
        setOAuthClientEnabled: vi.fn(),
    },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: {
        revokeAllTokensForClient: vi.fn(),
    },
}));

vi.mock("../../admin-rbac/admin-audit.service.js", () => ({
    adminAuditService: { logAdminEvent: vi.fn() },
}));

import { internalAdminRoutes } from "../internal-admin.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { internalAdminApplicationsService } from "../applications.service.js";
import { tokenService } from "../../token/index.js";
import { adminAuditService } from "../../admin-rbac/admin-audit.service.js";
import { permissionService } from "../../admin-rbac/permission.service.js";

const OAUTH_CLIENT_ID = "oauth-client-1";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/internal-admin", internalAdminRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("POST /internal-admin/oauth-clients/:id/disable cascades token revocation (SEC-048 / SESSION-03)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (internalAdminApplicationsService.setOAuthClientEnabled as any).mockResolvedValue({
            id: OAUTH_CLIENT_ID,
            enabled: false,
        });
        (tokenService.revokeAllTokensForClient as any).mockResolvedValue({
            accessTokensBlacklisted: 5,
            refreshTokensRevoked: 2,
        });
    });

    it("calls revokeAllTokensForClient and logs a distinct OAUTH_CLIENT_DISABLED event with the counts", async () => {
        const res = await request(buildApp()).post(`/internal-admin/oauth-clients/${OAUTH_CLIENT_ID}/disable`);

        expect(res.status).toBe(200);
        expect(tokenService.revokeAllTokensForClient).toHaveBeenCalledWith(OAUTH_CLIENT_ID);
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "OAUTH_CLIENT_DISABLED",
                actorId: "admin-1",
                targetResourceType: "OAUTH_CLIENT",
                targetResourceId: OAUTH_CLIENT_ID,
                metadata: { accessTokensBlacklisted: 5, refreshTokensRevoked: 2 },
            })
        );
    });

    it("includes the revocation counts in the response body", async () => {
        const res = await request(buildApp()).post(`/internal-admin/oauth-clients/${OAUTH_CLIENT_ID}/disable`);

        expect(res.status).toBe(200);
        expect(res.body.revoked).toEqual({ accessTokensBlacklisted: 5, refreshTokensRevoked: 2 });
    });

    it("rejects an admin who lacks the authcore.oauth_clients.update permission", async () => {
        (permissionService.hasPermission as any).mockResolvedValue(false);

        const res = await request(buildApp()).post(`/internal-admin/oauth-clients/${OAUTH_CLIENT_ID}/disable`);

        expect(res.status).toBe(403);
        expect(tokenService.revokeAllTokensForClient).not.toHaveBeenCalled();
    });
});
