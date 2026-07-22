import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding SESSION-03 / Ticket SEC-049, extended by Finding SESSION-05 /
 * Ticket SEC-051 (session + refresh/access token revocation)
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Confirms POST /internal-admin/users/:id/suspend surfaces the automatic revocation counts
 * (session + token, since SEC-051) in both the USER_SUSPENDED AdminAuditLog event's metadata
 * (the ticket's own "audit log entry confirming the automatic revocation occurred" requirement)
 * and the response body, and passes ip/userAgent through for the underlying audit trail.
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

vi.mock("../users.service.js", () => ({
    internalAdminUsersService: {
        suspend: vi.fn(),
    },
}));

vi.mock("../../admin-rbac/admin-audit.service.js", () => ({
    adminAuditService: { logAdminEvent: vi.fn() },
}));

import { internalAdminRoutes } from "../internal-admin.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { internalAdminUsersService } from "../users.service.js";
import { adminAuditService } from "../../admin-rbac/admin-audit.service.js";

const TARGET_USER_ID = "user-1";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/internal-admin", internalAdminRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("POST /internal-admin/users/:id/suspend surfaces automatic revocation (SEC-049 / SESSION-03)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (internalAdminUsersService.suspend as any).mockResolvedValue({
            user: { id: TARGET_USER_ID, isActive: false },
            sessionsRevoked: 2,
            refreshTokensRevoked: 3,
            accessTokensBlacklisted: 5,
        });
    });

    it("passes ip/userAgent through and logs USER_SUSPENDED with session+token counts in metadata", async () => {
        const res = await request(buildApp()).post(`/internal-admin/users/${TARGET_USER_ID}/suspend`);

        expect(res.status).toBe(200);
        expect(internalAdminUsersService.suspend).toHaveBeenCalledWith(TARGET_USER_ID, expect.anything(), undefined);
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "USER_SUSPENDED",
                actorId: "admin-1",
                targetUserId: TARGET_USER_ID,
                metadata: { sessionsRevoked: 2, refreshTokensRevoked: 3, accessTokensBlacklisted: 5 },
            })
        );
    });

    it("includes session+token revocation counts in the response body", async () => {
        const res = await request(buildApp()).post(`/internal-admin/users/${TARGET_USER_ID}/suspend`);

        expect(res.status).toBe(200);
        expect(res.body.sessionsRevoked).toBe(2);
        expect(res.body.refreshTokensRevoked).toBe(3);
        expect(res.body.accessTokensBlacklisted).toBe(5);
    });
});
