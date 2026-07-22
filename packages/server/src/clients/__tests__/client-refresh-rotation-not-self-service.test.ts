import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding OAUTH-03 / Ticket SEC-040
 * (docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, refreshRotationEnabled was part of the self-service PUT /clients/:id
 * updateClientSchema — any client owner could disable refresh-token reuse detection for their
 * own client with no admin gate and no distinct audit trail. This suite confirms the field is no
 * longer accepted on that self-service path at all: a client owner submitting it either has it
 * silently stripped (unknown/unrecognized field, zod's default non-strict behavior) or it is
 * simply never passed through to the repository update call — either way, the owner cannot
 * change it via this route (see oauth-client-refresh-rotation-route.test.ts for the new
 * admin-only replacement).
 */

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, _res: any, next: any) => {
        req.user = { id: "owner-1", role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../middleware/rate-limit.middleware.js", () => ({
    rateLimitByUser: vi.fn(() => (_req: any, _res: any, next: any) => next()),
    rateLimitByIp: vi.fn(() => (_req: any, _res: any, next: any) => next()),
}));

const CLIENT = vi.hoisted(() => ({ id: "client-1", name: "My Client", applicationId: "app-1" }));

vi.mock("../client.repository.js", () => ({
    clientRepository: {
        findByClientId: vi.fn().mockResolvedValue(CLIENT),
        isOwner: vi.fn().mockResolvedValue(true),
        update: vi.fn(),
    },
}));

vi.mock("../client.service.js", () => ({
    clientService: {
        sanitize: (c: any) => c,
    },
    validateScopes: vi.fn(),
    validateRedirectUris: vi.fn(),
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logApplicationUpdated: vi.fn() },
}));

vi.mock("../../webhooks/webhooks.service.js", () => ({
    webhookService: { deliverEventForClient: vi.fn() },
}));

vi.mock("../../admin-rbac/permission.service.js", () => ({
    permissionService: { isInternalAdmin: vi.fn().mockResolvedValue(false) },
}));

import { clientRoutes } from "../clients.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { clientRepository } from "../client.repository.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/clients", clientRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("Self-service client update no longer accepts refreshRotationEnabled (SEC-040 / OAUTH-03)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (clientRepository.findByClientId as any).mockResolvedValue(CLIENT);
        (clientRepository.isOwner as any).mockResolvedValue(true);
        (clientRepository.update as any).mockResolvedValue({ ...CLIENT, name: "Updated Name" });
    });

    it("a client owner submitting refreshRotationEnabled alongside a legitimate field never has it reach the repository update call", async () => {
        const res = await request(buildApp())
            .put("/clients/client-1")
            .send({ name: "Updated Name", refreshRotationEnabled: false });

        expect(res.status).toBe(200);
        expect(clientRepository.update).toHaveBeenCalledTimes(1);
        const [, updateData] = (clientRepository.update as any).mock.calls[0];
        expect(updateData).not.toHaveProperty("refreshRotationEnabled");
    });

    it("an update consisting of only refreshRotationEnabled results in an effectively empty update (the field is stripped, not honored)", async () => {
        const res = await request(buildApp()).put("/clients/client-1").send({ refreshRotationEnabled: false });

        expect(res.status).toBe(200);
        const [, updateData] = (clientRepository.update as any).mock.calls[0];
        expect(updateData).not.toHaveProperty("refreshRotationEnabled");
    });
});
