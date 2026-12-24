import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding SESSION-05 / Ticket SEC-051
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Confirms DELETE /sessions/revoke-all-sessions (the platform's primary self-service "I think
 * I'm compromised" action) now calls the shared securityRevocationService primitive with the
 * "revoke_all_sessions" trigger, instead of only sessionService.revokeAllUserSessions as before.
 */

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, _res: any, next: any) => {
        req.user = { id: "user-1", role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../security/security-revocation.service.js", () => ({
    securityRevocationService: {
        revokeAllForUser: vi
            .fn()
            .mockResolvedValue({ sessionsRevoked: 1, refreshTokensRevoked: 1, accessTokensBlacklisted: 1 }),
    },
}));

vi.mock("../session.service.js", () => ({
    sessionService: {
        getUserSessions: vi.fn(),
        revokeAllOtherSessions: vi.fn(),
        getSession: vi.fn(),
        revokeSession: vi.fn(),
        revokeAllUserSessions: vi.fn(),
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logSessionRevoked: vi.fn() },
}));

vi.mock("../../admin-rbac/permission.service.js", () => ({
    permissionService: { isInternalAdmin: vi.fn().mockResolvedValue(false) },
}));

import { sessionRoutes } from "../session.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { securityRevocationService } from "../../security/security-revocation.service.js";
import { sessionService } from "../session.service.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/sessions", sessionRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("POST /sessions/revoke-all uses the shared revocation primitive (SEC-051 / SESSION-05)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (securityRevocationService.revokeAllForUser as any).mockResolvedValue({
            sessionsRevoked: 1,
            refreshTokensRevoked: 1,
            accessTokensBlacklisted: 1,
        });
    });

    it("calls securityRevocationService.revokeAllForUser with the revoke_all_sessions trigger, not sessionService.revokeAllUserSessions directly", async () => {
        const res = await request(buildApp()).delete("/sessions/revoke-all-sessions");

        expect(res.status).toBe(200);
        expect(securityRevocationService.revokeAllForUser).toHaveBeenCalledWith(
            "user-1",
            "revoke_all_sessions",
            expect.anything(),
            undefined
        );
        expect(sessionService.revokeAllUserSessions).not.toHaveBeenCalled();
    });
});
