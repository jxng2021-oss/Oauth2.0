import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding OAUTH-09 / Ticket SEC-019
 * (docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Confirms POST /internal-admin/signing-keys/:kid/revoke is gated behind the dedicated
 * authcore.signing_keys.revoke permission (distinct from .rotate) and always logs a
 * SIGNING_KEY_REVOKED AdminAuditLog event on success, per the ticket's explicit requirement
 * that this be built in as part of the ticket, not an afterthought.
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

vi.mock("../../keys/key.service.js", () => ({
    keyService: { revokeKey: vi.fn() },
}));

vi.mock("../../admin-rbac/admin-audit.service.js", () => ({
    adminAuditService: { logAdminEvent: vi.fn() },
}));

import { internalAdminRoutes } from "../internal-admin.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { permissionService } from "../../admin-rbac/permission.service.js";
import { keyService } from "../../keys/key.service.js";
import { adminAuditService } from "../../admin-rbac/admin-audit.service.js";

const ADMIN_ID = "admin-1";
const KID = "kid-to-revoke";
const OAUTH_CLIENT_ID = "oauth-client-1";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/internal-admin", internalAdminRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("POST /internal-admin/signing-keys/:kid/revoke (SEC-019 / OAUTH-09)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (permissionService.isInternalAdmin as any).mockResolvedValue(true);
    });

    it("rejects an admin who lacks the authcore.signing_keys.revoke permission", async () => {
        (permissionService.hasPermission as any).mockResolvedValue(false);

        const res = await request(buildApp())
            .post(`/internal-admin/signing-keys/${KID}/revoke`)
            .set("x-test-user-id", ADMIN_ID)
            .send({});

        expect(res.status).toBe(403);
        expect(keyService.revokeKey).not.toHaveBeenCalled();
    });

    it("an admin holding the permission can revoke the key, and it is always logged to AdminAuditLog", async () => {
        (permissionService.hasPermission as any).mockResolvedValue(true);
        (keyService.revokeKey as any).mockResolvedValue({
            kid: KID,
            oauthClientId: OAUTH_CLIENT_ID,
            isRevoked: true,
            revokedAt: new Date(),
        });

        const res = await request(buildApp())
            .post(`/internal-admin/signing-keys/${KID}/revoke`)
            .set("x-test-user-id", ADMIN_ID)
            .send({ reason: "suspected key compromise" });

        expect(res.status).toBe(200);
        expect(keyService.revokeKey).toHaveBeenCalledWith(KID);
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "SIGNING_KEY_REVOKED",
                actorId: ADMIN_ID,
                targetResourceType: "OAUTH_CLIENT",
                targetResourceId: OAUTH_CLIENT_ID,
                metadata: expect.objectContaining({ kid: KID, reason: "suspected key compromise" }),
            })
        );
    });
});
