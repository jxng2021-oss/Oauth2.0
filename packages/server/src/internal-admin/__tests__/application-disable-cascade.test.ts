import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding SESSION-03 / Ticket SEC-047
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Confirms POST /internal-admin/applications/:id/disable now calls
 * tokenService.revokeAllTokensForApplication and includes the resulting counts in the
 * APPLICATION_DISABLED AdminAuditLog event's metadata (the ticket's own "including count of
 * sessions/tokens affected" observability requirement), and that the response reflects the
 * revocation outcome.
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
        setActive: vi.fn(),
    },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: {
        revokeAllTokensForApplication: vi.fn(),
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

const APPLICATION_ID = "application-1";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/internal-admin", internalAdminRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("POST /internal-admin/applications/:id/disable cascades token revocation (SEC-047 / SESSION-03)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (internalAdminApplicationsService.setActive as any).mockResolvedValue({ id: APPLICATION_ID, isActive: false });
        (tokenService.revokeAllTokensForApplication as any).mockResolvedValue({
            accessTokensBlacklisted: 4,
            refreshTokensRevoked: 2,
            clientsAffected: 3,
        });
    });

    it("calls revokeAllTokensForApplication and includes the counts in the audit log metadata", async () => {
        const res = await request(buildApp()).post(`/internal-admin/applications/${APPLICATION_ID}/disable`);

        expect(res.status).toBe(200);
        expect(tokenService.revokeAllTokensForApplication).toHaveBeenCalledWith(APPLICATION_ID);
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "APPLICATION_DISABLED",
                actorId: "admin-1",
                targetResourceType: "APPLICATION",
                targetResourceId: APPLICATION_ID,
                metadata: { accessTokensBlacklisted: 4, refreshTokensRevoked: 2, clientsAffected: 3 },
            })
        );
    });

    it("includes the revocation counts in the response body", async () => {
        const res = await request(buildApp()).post(`/internal-admin/applications/${APPLICATION_ID}/disable`);

        expect(res.status).toBe(200);
        expect(res.body.revoked).toEqual({ accessTokensBlacklisted: 4, refreshTokensRevoked: 2, clientsAffected: 3 });
    });

    it("revocation runs even when there is nothing to revoke (zero counts, no error)", async () => {
        (tokenService.revokeAllTokensForApplication as any).mockResolvedValue({
            accessTokensBlacklisted: 0,
            refreshTokensRevoked: 0,
            clientsAffected: 0,
        });

        const res = await request(buildApp()).post(`/internal-admin/applications/${APPLICATION_ID}/disable`);

        expect(res.status).toBe(200);
        expect(tokenService.revokeAllTokensForApplication).toHaveBeenCalledWith(APPLICATION_ID);
    });
});
