import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding SESSION-03 / Ticket SEC-048
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, the only developer-facing way to disable an OAuth Client — PUT /clients/:id
 * with enabled: false, since there is no dedicated disable action for clients the way
 * applications/application.controller.ts::deactivate is for Applications — only flipped
 * `enabled` with no cascading revocation of already-issued tokens. This suite confirms the
 * ticket's own required behavior: disabling (a true->false transition) now cascades into
 * tokenService.revokeAllTokensForClient, while an ordinary update that happens to include
 * enabled: true, or a client that was already disabled, does not spuriously re-trigger it.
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

const CLIENT = vi.hoisted(() => ({ id: "client-1", name: "My Client", applicationId: "app-1", enabled: true }));

vi.mock("../client.repository.js", () => ({
    clientRepository: {
        findByClientId: vi.fn(),
        isOwner: vi.fn().mockResolvedValue(true),
        update: vi.fn(),
    },
}));

vi.mock("../client.service.js", () => ({
    clientService: { sanitize: (c: any) => c },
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

vi.mock("../../token/index.js", () => ({
    tokenService: { revokeAllTokensForClient: vi.fn() },
}));

import { clientRoutes } from "../clients.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { clientRepository } from "../client.repository.js";
import { tokenService } from "../../token/index.js";
import { auditService } from "../../audit/audit.service.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/clients", clientRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("Disabling a client (true->false) cascades token revocation (SEC-048 / SESSION-03)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (clientRepository.findByClientId as any).mockResolvedValue({ ...CLIENT, enabled: true });
        (clientRepository.isOwner as any).mockResolvedValue(true);
        (tokenService.revokeAllTokensForClient as any).mockResolvedValue({
            accessTokensBlacklisted: 3,
            refreshTokensRevoked: 1,
        });
    });

    it("ticket's required behavior: enabled true->false cascades revocation and includes counts in the response and audit log", async () => {
        (clientRepository.update as any).mockResolvedValue({ ...CLIENT, enabled: false });

        const res = await request(buildApp()).put("/clients/client-1").send({ enabled: false });

        expect(res.status).toBe(200);
        expect(tokenService.revokeAllTokensForClient).toHaveBeenCalledWith("client-1");
        expect(res.body.revoked).toEqual({ accessTokensBlacklisted: 3, refreshTokensRevoked: 1 });
        expect(auditService.logApplicationUpdated).toHaveBeenCalledWith(
            "owner-1",
            "app-1",
            expect.anything(),
            undefined,
            { revoked: { accessTokensBlacklisted: 3, refreshTokensRevoked: 1 } }
        );
    });

    it("an ordinary update that also sends enabled: true does not trigger revocation", async () => {
        (clientRepository.update as any).mockResolvedValue({ ...CLIENT, name: "New Name", enabled: true });

        const res = await request(buildApp()).put("/clients/client-1").send({ name: "New Name", enabled: true });

        expect(res.status).toBe(200);
        expect(tokenService.revokeAllTokensForClient).not.toHaveBeenCalled();
        expect(res.body.revoked).toBeUndefined();
    });

    it("re-submitting enabled: false on an already-disabled client does not re-trigger revocation", async () => {
        (clientRepository.findByClientId as any).mockResolvedValue({ ...CLIENT, enabled: false });
        (clientRepository.update as any).mockResolvedValue({ ...CLIENT, enabled: false });

        const res = await request(buildApp()).put("/clients/client-1").send({ enabled: false });

        expect(res.status).toBe(200);
        expect(tokenService.revokeAllTokensForClient).not.toHaveBeenCalled();
    });

    it("an update with no enabled field at all does not trigger revocation", async () => {
        (clientRepository.update as any).mockResolvedValue({ ...CLIENT, name: "New Name" });

        const res = await request(buildApp()).put("/clients/client-1").send({ name: "New Name" });

        expect(res.status).toBe(200);
        expect(tokenService.revokeAllTokensForClient).not.toHaveBeenCalled();
    });
});
