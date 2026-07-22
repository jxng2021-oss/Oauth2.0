import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding TENANT-02 / Ticket SEC-003
 * (docs/security/MULTI-TENANCY-AUTHORIZATION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * requireClient (client.middleware.ts) and requireApplication (application.middleware.ts) both
 * used to source their admin-bypass check from the legacy `req.user.role === "ADMIN"` field.
 * Both now call permissionService.isInternalAdmin, which checks the AdminUserRole grant table
 * instead. This suite exercises both middleware functions directly, confirming: the owner path
 * never touches the permission service (short-circuited), a non-owner non-admin is rejected, and
 * a non-owner internal admin is allowed through.
 */

vi.mock("../../clients/client.repository.js", () => ({
    clientRepository: { findByClientId: vi.fn() },
}));

vi.mock("../../applications/application.repository.js", () => ({
    applicationRepository: { findById: vi.fn() },
}));

vi.mock("../../admin-rbac/permission.service.js", () => ({
    permissionService: { isInternalAdmin: vi.fn() },
}));

import { requireClient } from "../client.middleware.js";
import { requireApplication } from "../application.middleware.js";
import { clientRepository } from "../../clients/client.repository.js";
import { applicationRepository } from "../../applications/application.repository.js";
import { permissionService } from "../../admin-rbac/permission.service.js";

const OWNER_ID = "owner-1";
const OTHER_USER_ID = "other-user-1";
const CLIENT_ID = "client-1";
const APPLICATION_ID = "app-1";

function buildReqRes(userId: string, paramId: string) {
    const req: any = { params: { id: paramId }, user: { id: userId }, originalUrl: "/test" };
    const res: any = {};
    const next = vi.fn();
    return { req, res, next };
}

describe("requireClient — admin bypass (SEC-003 / TENANT-02)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (clientRepository.findByClientId as any).mockResolvedValue({
            id: CLIENT_ID,
            application: { ownerId: OWNER_ID, name: "Victim App", workspaceId: "ws-1" },
        });
    });

    it("owner passes without ever calling the permission service", async () => {
        const { req, res, next } = buildReqRes(OWNER_ID, CLIENT_ID);
        await requireClient(req, res, next);
        expect(next).toHaveBeenCalledWith(); // called with no error
        expect(permissionService.isInternalAdmin).not.toHaveBeenCalled();
    });

    it("non-owner, non-admin is rejected with 403", async () => {
        (permissionService.isInternalAdmin as any).mockResolvedValue(false);
        const { req, res, next } = buildReqRes(OTHER_USER_ID, CLIENT_ID);
        await requireClient(req, res, next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    });

    it("non-owner internal admin (AdminUserRole-backed) is allowed through", async () => {
        (permissionService.isInternalAdmin as any).mockResolvedValue(true);
        const { req, res, next } = buildReqRes(OTHER_USER_ID, CLIENT_ID);
        await requireClient(req, res, next);
        expect(next).toHaveBeenCalledWith();
        expect(permissionService.isInternalAdmin).toHaveBeenCalledWith(OTHER_USER_ID);
    });
});

describe("requireApplication — admin bypass (SEC-003 / TENANT-02)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (applicationRepository.findById as any).mockResolvedValue({
            id: APPLICATION_ID,
            ownerId: OWNER_ID,
            name: "Victim App",
            workspaceId: "ws-1",
        });
    });

    it("owner passes without ever calling the permission service", async () => {
        const { req, res, next } = buildReqRes(OWNER_ID, APPLICATION_ID);
        await requireApplication(req, res, next);
        expect(next).toHaveBeenCalledWith();
        expect(permissionService.isInternalAdmin).not.toHaveBeenCalled();
    });

    it("non-owner, non-admin is rejected with 403", async () => {
        (permissionService.isInternalAdmin as any).mockResolvedValue(false);
        const { req, res, next } = buildReqRes(OTHER_USER_ID, APPLICATION_ID);
        await requireApplication(req, res, next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    });

    it("non-owner internal admin (AdminUserRole-backed) is allowed through", async () => {
        (permissionService.isInternalAdmin as any).mockResolvedValue(true);
        const { req, res, next } = buildReqRes(OTHER_USER_ID, APPLICATION_ID);
        await requireApplication(req, res, next);
        expect(next).toHaveBeenCalledWith();
        expect(permissionService.isInternalAdmin).toHaveBeenCalledWith(OTHER_USER_ID);
    });
});
