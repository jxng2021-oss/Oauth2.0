import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

/**
 * POST /internal-admin/oauth-clients/:id/pkce: exempting a client from PKCE is a security
 * downgrade, so (like refresh rotation) it is internal-admin only, needs a reason, is audited,
 * and is refused outright for public clients.
 */

vi.mock("../../lib/prisma.js", () => ({
    prisma: { oAuthClient: { findUnique: vi.fn(), update: vi.fn() } },
}));
vi.mock("../../admin-rbac/admin-audit.service.js", () => ({ adminAuditService: { logAdminEvent: vi.fn() } }));
vi.mock("../../token/index.js", () => ({ tokenService: {} }));
vi.mock("../../clients/client.repository.js", () => ({ clientRepository: {} }));

import { internalAdminApplicationsController } from "../applications.controller.js";
import { internalAdminApplicationsService } from "../applications.service.js";
import { adminAuditService } from "../../admin-rbac/admin-audit.service.js";
import { prisma } from "../../lib/prisma.js";

function call(body: unknown) {
    const req = {
        params: { id: "oc-1" },
        body,
        user: { id: "admin-1" },
        ip: "10.0.0.1",
        get: () => "ua",
    } as unknown as Request;
    const res = { json: vi.fn() } as unknown as Response;
    const next = vi.fn();
    return internalAdminApplicationsController.setOAuthClientPkceRequired(req, res, next).then(() => ({ res, next }));
}

describe("internal admin: set a client's PKCE requirement", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(prisma.oAuthClient.update).mockImplementation((async (args: { data: object }) => ({
            id: "oc-1",
            ...args.data,
        })) as never);
    });

    it("exempts a confidential client, with the reason in the admin audit log", async () => {
        vi.mocked(prisma.oAuthClient.findUnique).mockResolvedValue({ id: "oc-1", clientType: "CONFIDENTIAL" } as never);
        const { res, next } = await call({ pkceRequired: false, reason: "  OIDF conformance run  " });

        expect(next).not.toHaveBeenCalled();
        expect(prisma.oAuthClient.update).toHaveBeenCalledWith({
            where: { id: "oc-1" },
            data: { pkceRequired: false },
        });
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "OAUTH_CLIENT_PKCE_REQUIREMENT_UPDATED",
                actorId: "admin-1",
                targetResourceId: "oc-1",
                metadata: { pkceRequired: false, reason: "OIDF conformance run" },
            })
        );
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: "PKCE requirement updated" }));
    });

    it("refuses to exempt a public client and writes nothing", async () => {
        vi.mocked(prisma.oAuthClient.findUnique).mockResolvedValue({ id: "oc-1", clientType: "PUBLIC" } as never);
        const { next } = await call({ pkceRequired: false, reason: "please" });

        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400, code: "validation_error" }));
        expect(prisma.oAuthClient.update).not.toHaveBeenCalled();
        expect(adminAuditService.logAdminEvent).not.toHaveBeenCalled();
    });

    it("lets PKCE be turned back on for any client", async () => {
        vi.mocked(prisma.oAuthClient.findUnique).mockResolvedValue({ id: "oc-1", clientType: "PUBLIC" } as never);
        await expect(internalAdminApplicationsService.setOAuthClientPkceRequired("oc-1", true)).resolves.toMatchObject({
            pkceRequired: true,
        });
    });

    it("answers 404 for an unknown client", async () => {
        vi.mocked(prisma.oAuthClient.findUnique).mockResolvedValue(null as never);
        const { next } = await call({ pkceRequired: true, reason: "r" });
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404, code: "client_not_found" }));
    });

    it.each([
        ["a non-boolean pkceRequired", { pkceRequired: "false", reason: "r" }],
        ["a missing reason", { pkceRequired: false }],
        ["a blank reason", { pkceRequired: false, reason: "   " }],
        ["no body", undefined],
    ])("rejects %s without touching the client", async (_label, body) => {
        const { next } = await call(body);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400, code: "validation_error" }));
        expect(prisma.oAuthClient.findUnique).not.toHaveBeenCalled();
        expect(adminAuditService.logAdminEvent).not.toHaveBeenCalled();
    });
});
