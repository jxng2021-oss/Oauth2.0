import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Route-level regression coverage for Finding TENANT-04 / Ticket SEC-002
 * (docs/security/MULTI-TENANCY-AUTHORIZATION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Exercises the real route wiring (clients.routes.ts) and the real controller, confirming a
 * non-owning authenticated user gets 403 from POST /clients/:id/rotate-secret and that the audit
 * log for a successful rotation fires only on the authorized path.
 */

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, res: any, next: any) => {
        const id = req.header("x-test-user-id");
        if (!id) {
            res.status(401).json({ error: "missing_session" });
            return;
        }
        req.user = { id, role: req.header("x-test-user-role") ?? "USER", clientId: "system", scope: "" };
        next();
    },
}));

// clients.routes.ts's admin-only GET "/" now gates via requireInternalAdmin (Ticket SEC-003 /
// Finding TENANT-02) instead of the legacy req.user.role field — not exercised by the tests in
// this file (rotate-secret only), but the route module still imports it at load time.
vi.mock("../../admin-rbac/permission.service.js", () => ({
    permissionService: {
        isInternalAdmin: vi.fn(async () => false),
    },
}));

vi.mock("../../middleware/rate-limit.middleware.js", () => ({
    rateLimitByUser: () => (_req: any, _res: any, next: any) => next(),
    rateLimitByIp: () => (_req: any, _res: any, next: any) => next(),
}));

import { Router } from "express";

vi.mock("../../keys/keys.routes.js", () => ({ keyRoutes: Router() }));
vi.mock("../../webhooks/webhooks.routes.js", () => ({ webhookRoutes: Router() }));
vi.mock("../../api-keys/api-keys.routes.js", () => ({ apiKeyRoutes: Router() }));
vi.mock("../client-sessions.routes.js", () => ({ clientSessionsRoutes: Router() }));

vi.mock("../client.repository.js", () => ({
    clientRepository: {
        findByClientId: vi.fn(),
        isOwner: vi.fn(),
        updateSecret: vi.fn(),
        findAll: vi.fn(),
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logOAuthClientSecretRotated: vi.fn(),
        logApplicationUpdated: vi.fn(),
        logApplicationDeleted: vi.fn(),
    },
}));

vi.mock("../../webhooks/webhooks.service.js", () => ({
    webhookService: {
        deliverEventForClient: vi.fn(),
    },
}));

import { clientRoutes } from "../clients.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { clientRepository } from "../client.repository.js";
import { auditService } from "../../audit/audit.service.js";
import { permissionService } from "../../admin-rbac/permission.service.js";

const CLIENT_ID = "client-1";
const OWNER_ID = "owner-1";
const OTHER_USER_ID = "other-user-1";

const CONFIDENTIAL_CLIENT = {
    id: CLIENT_ID,
    clientType: "CONFIDENTIAL",
    application: { ownerId: OWNER_ID },
};

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/clients", clientRoutes);
    app.use(errorMiddleware);
    return app;
}

function asOwner(req: request.Test) {
    return req.set("x-test-user-id", OWNER_ID).set("x-test-user-role", "USER");
}
function asOtherUser(req: request.Test) {
    return req.set("x-test-user-id", OTHER_USER_ID).set("x-test-user-role", "USER");
}

describe("POST /clients/:id/rotate-secret — tenant isolation (SEC-002 / TENANT-04)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (clientRepository.findByClientId as any).mockResolvedValue(CONFIDENTIAL_CLIENT);
    });

    it("rejects a request with no authenticated session", async () => {
        const res = await request(buildApp()).post(`/clients/${CLIENT_ID}/rotate-secret`);
        expect(res.status).toBe(401);
    });

    it("rejects a non-owning authenticated user (cross-tenant) and never rotates the secret", async () => {
        (clientRepository.isOwner as any).mockResolvedValue(false);

        const res = await asOtherUser(request(buildApp()).post(`/clients/${CLIENT_ID}/rotate-secret`));

        expect(res.status).toBe(403);
        expect(clientRepository.updateSecret).not.toHaveBeenCalled();
        expect(auditService.logOAuthClientSecretRotated).not.toHaveBeenCalled();
    });

    it("allows the owning user to rotate their own client's secret and logs the audit event", async () => {
        (clientRepository.isOwner as any).mockResolvedValue(true);
        (clientRepository.updateSecret as any).mockResolvedValue(undefined);

        const res = await asOwner(request(buildApp()).post(`/clients/${CLIENT_ID}/rotate-secret`));

        expect(res.status).toBe(200);
        expect(res.body.clientSecret).toEqual(expect.any(String));
        expect(clientRepository.updateSecret).toHaveBeenCalledWith(CLIENT_ID, expect.any(String));
        expect(auditService.logOAuthClientSecretRotated).toHaveBeenCalledWith(
            OWNER_ID,
            CLIENT_ID,
            expect.any(String),
            undefined
        );
    });
});

describe("GET /clients — admin-only listAll (SEC-003 / TENANT-02)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (clientRepository.findAll as any).mockResolvedValue([CONFIDENTIAL_CLIENT]);
    });

    it("rejects a non-admin authenticated user — now gated by requireInternalAdmin instead of the legacy requireAdmin", async () => {
        (permissionService.isInternalAdmin as any).mockResolvedValue(false);

        const res = await asOwner(request(buildApp()).get("/clients"));

        expect(res.status).toBe(403);
        expect(clientRepository.findAll).not.toHaveBeenCalled();
    });

    it("allows a user holding an internal AdminUserRole grant", async () => {
        (permissionService.isInternalAdmin as any).mockResolvedValue(true);

        const res = await asOwner(request(buildApp()).get("/clients"));

        expect(res.status).toBe(200);
        expect(clientRepository.findAll).toHaveBeenCalled();
    });
});
