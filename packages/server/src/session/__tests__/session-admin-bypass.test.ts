import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding TENANT-02 / Ticket SEC-003
 * (docs/security/MULTI-TENANCY-AUTHORIZATION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * session.controller.ts::revokeSession used to allow revoking another user's session if
 * `req.user.role === "ADMIN"` — an un-scoped, unaudited bypass outside the AdminRole system. It
 * now sources admin status from permissionService.isInternalAdmin instead. This suite confirms:
 * the owner path never calls the permission service (short-circuited by `&&`), a non-owner
 * non-admin is rejected, and a non-owner internal-admin (per the new AdminUserRole-backed check)
 * is allowed through — matching the old role==="ADMIN" behavior's *shape*, but sourced correctly.
 */

vi.mock("../session.service.js", () => ({
    sessionService: {
        getSession: vi.fn(),
        revokeSession: vi.fn(),
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logSessionRevoked: vi.fn(),
    },
}));

vi.mock("../../admin-rbac/permission.service.js", () => ({
    permissionService: {
        isInternalAdmin: vi.fn(),
    },
}));

import { sessionController } from "../session.controller.js";
import { sessionService } from "../session.service.js";
import { permissionService } from "../../admin-rbac/permission.service.js";

const OWNER_ID = "owner-1";
const OTHER_USER_ID = "other-user-1";
const SESSION_TOKEN = "session-token-1";

function buildReqRes(userId: string) {
    const req: any = {
        params: { sessionToken: SESSION_TOKEN },
        user: { id: userId },
        ip: "127.0.0.1",
        get: () => undefined,
    };
    const res: any = { json: vi.fn() };
    const next = vi.fn();
    return { req, res, next };
}

describe("sessionController.revokeSession — admin bypass (SEC-003 / TENANT-02)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (sessionService.getSession as any).mockResolvedValue({ id: "sess-row-1", userId: OWNER_ID });
    });

    it("the owning user can revoke their own session without ever calling the permission service", async () => {
        const { req, res, next } = buildReqRes(OWNER_ID);

        await sessionController.revokeSession(req, res, next);

        expect(next).not.toHaveBeenCalled();
        expect(res.json).toHaveBeenCalledWith({ message: "Session revoked sucessfully" });
        expect(permissionService.isInternalAdmin).not.toHaveBeenCalled();
    });

    it("a non-owning, non-admin user is rejected with 403", async () => {
        (permissionService.isInternalAdmin as any).mockResolvedValue(false);
        const { req, res, next } = buildReqRes(OTHER_USER_ID);

        await sessionController.revokeSession(req, res, next);

        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
        expect(sessionService.revokeSession).not.toHaveBeenCalled();
    });

    it("a non-owning internal admin (AdminUserRole-backed, not the legacy role field) is allowed to revoke", async () => {
        (permissionService.isInternalAdmin as any).mockResolvedValue(true);
        const { req, res, next } = buildReqRes(OTHER_USER_ID);

        await sessionController.revokeSession(req, res, next);

        expect(next).not.toHaveBeenCalled();
        expect(permissionService.isInternalAdmin).toHaveBeenCalledWith(OTHER_USER_ID);
        expect(sessionService.revokeSession).toHaveBeenCalledWith(SESSION_TOKEN);
    });
});
