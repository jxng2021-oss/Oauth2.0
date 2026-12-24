import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding TENANT-01 / Ticket SEC-001
 * (docs/security/MULTI-TENANCY-AUTHORIZATION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, GET/POST /applications/:id/oauth-clients and
 * GET/PUT/DELETE /applications/:id/oauth-providers/:provider were wired with only
 * `authenticate` — any authenticated user could read/create OAuth clients and
 * read/overwrite/delete social-login provider credentials for an Application they
 * did not own. This suite exercises the real route wiring (applications.routes.ts)
 * and the real `requireApplication` middleware against a mocked repository/service
 * layer, asserting non-owners are rejected and owners/admins are not.
 */

// ---- Mocks (hoisted above imports by vitest) --------------------------------

vi.mock("../../middleware/auth.middleware.js", () => {
    return {
        // Test-only stand-in: reads identity from request headers instead of a real
        // cookie/session lookup, so these tests don't require a live database.
        authenticate: (req: any, res: any, next: any) => {
            const id = req.header("x-test-user-id");
            if (!id) {
                res.status(401).json({ error: "missing_session" });
                return;
            }
            req.user = { id, role: req.header("x-test-user-role") ?? "USER", clientId: "system", scope: "" };
            next();
        },
    };
});

// requireApplication (application.middleware.js) now sources admin-bypass status from
// permissionService.isInternalAdmin (Ticket SEC-003 / Finding TENANT-02) instead of the legacy
// req.user.role field — "admin-1" is this file's ADMIN_ID constant, inlined here since vi.mock
// factories are hoisted above module-level const declarations.
vi.mock("../../admin-rbac/permission.service.js", () => ({
    permissionService: {
        isInternalAdmin: vi.fn(async (userId: string) => userId === "admin-1"),
    },
}));

vi.mock("../../middleware/rate-limit.middleware.js", () => ({
    rateLimitByUser: () => (_req: any, _res: any, next: any) => next(),
    rateLimitByIp: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock("../../middleware/workspace.middleware.js", () => ({
    requireWorkspace: (_req: any, _res: any, next: any) => next(),
}));

vi.mock("../application.repository.js", () => ({
    applicationRepository: {
        findById: vi.fn(),
        findAll: vi.fn(),
        findAllByOwnerSummary: vi.fn(),
        update: vi.fn(),
        deactivate: vi.fn(),
        activate: vi.fn(),
        isOwner: vi.fn(),
        purgeOne: vi.fn(),
    },
}));

vi.mock("../../clients/client.repository.js", () => ({
    clientRepository: {
        findAllByApplication: vi.fn(),
    },
}));

vi.mock("../../clients/client.service.js", () => ({
    clientService: {
        createForApplication: vi.fn(),
        sanitize: vi.fn((c: any) => c),
    },
}));

vi.mock("../../clients/client-oauth-provider.service.js", () => ({
    SUPPORTED_OAUTH_PROVIDERS: ["google", "github"],
    clientOAuthProviderService: {
        listForClient: vi.fn(),
        upsertForClient: vi.fn(),
        removeForClient: vi.fn(),
        validate: vi.fn(),
        getMissingOAuthProviders: vi.fn(() => []),
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logApplicationCreated: vi.fn(),
        logApplicationUpdated: vi.fn(),
        logApplicationDeleted: vi.fn(),
        logApplicationSecurityPolicyUpdated: vi.fn(),
    },
}));

vi.mock("../../webhooks/webhooks.service.js", () => ({
    webhookService: {
        deliverEventForClient: vi.fn(),
        deliverEventForApplication: vi.fn(),
    },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: {
        revokeAllTokensForClient: vi.fn(),
    },
}));

// ---- Imports (after mocks) ---------------------------------------------------

import { applicationRoutes } from "../applications.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { applicationRepository } from "../application.repository.js";
import { clientRepository } from "../../clients/client.repository.js";
import { clientService } from "../../clients/client.service.js";
import { clientOAuthProviderService } from "../../clients/client-oauth-provider.service.js";

const OWNER_ID = "owner-1";
const OTHER_USER_ID = "other-user-1";
const ADMIN_ID = "admin-1";
const APPLICATION_ID = "app-1";

const OWNED_APPLICATION = {
    id: APPLICATION_ID,
    name: "Victim App",
    ownerId: OWNER_ID,
    workspaceId: "ws-1",
    isActive: true,
    signInMethods: "email",
};

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/applications", applicationRoutes);
    app.use(errorMiddleware);
    return app;
}

function asOwner(req: request.Test) {
    return req.set("x-test-user-id", OWNER_ID).set("x-test-user-role", "USER");
}
function asOtherUser(req: request.Test) {
    return req.set("x-test-user-id", OTHER_USER_ID).set("x-test-user-role", "USER");
}
function asAdmin(req: request.Test) {
    return req.set("x-test-user-id", ADMIN_ID).set("x-test-user-role", "ADMIN");
}

describe("Application OAuth-client / OAuth-provider routes — tenant isolation (SEC-001 / TENANT-01)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (applicationRepository.findById as any).mockImplementation(async (id: string) =>
            id === APPLICATION_ID ? OWNED_APPLICATION : null
        );
        (clientRepository.findAllByApplication as any).mockResolvedValue([]);
        (clientService.createForApplication as any).mockResolvedValue({
            client: { id: "client-1", applicationId: APPLICATION_ID },
            rawSecret: "secret-value",
        });
        (clientOAuthProviderService.listForClient as any).mockResolvedValue([]);
        (clientOAuthProviderService.upsertForClient as any).mockResolvedValue(undefined);
        (clientOAuthProviderService.removeForClient as any).mockResolvedValue(undefined);
    });

    describe("GET /applications/:id/oauth-clients", () => {
        it("rejects a request with no authenticated session", async () => {
            const res = await request(buildApp()).get(`/applications/${APPLICATION_ID}/oauth-clients`);
            expect(res.status).toBe(401);
        });

        it("rejects a non-owning authenticated user (cross-tenant)", async () => {
            const res = await asOtherUser(request(buildApp()).get(`/applications/${APPLICATION_ID}/oauth-clients`));
            expect(res.status).toBe(403);
            expect(clientRepository.findAllByApplication).not.toHaveBeenCalled();
        });

        it("allows the owning user", async () => {
            const res = await asOwner(request(buildApp()).get(`/applications/${APPLICATION_ID}/oauth-clients`));
            expect(res.status).toBe(200);
            expect(clientRepository.findAllByApplication).toHaveBeenCalledWith(APPLICATION_ID);
        });

        it("allows a platform admin who does not own the application", async () => {
            const res = await asAdmin(request(buildApp()).get(`/applications/${APPLICATION_ID}/oauth-clients`));
            expect(res.status).toBe(200);
        });

        it("returns 404 for a nonexistent application", async () => {
            const res = await asOwner(request(buildApp()).get(`/applications/does-not-exist/oauth-clients`));
            expect(res.status).toBe(404);
        });
    });

    describe("POST /applications/:id/oauth-clients", () => {
        const payload = {
            name: "Rogue Client",
            platform: "web",
            clientType: "CONFIDENTIAL",
            allowedScopes: "openid",
            redirectUris: ["https://attacker.example/cb"],
        };

        it("rejects a non-owning authenticated user and never reaches client creation", async () => {
            const res = await asOtherUser(
                request(buildApp()).post(`/applications/${APPLICATION_ID}/oauth-clients`).send(payload)
            );
            expect(res.status).toBe(403);
            expect(clientService.createForApplication).not.toHaveBeenCalled();
        });

        it("allows the owning user to create a client under their own application", async () => {
            const res = await asOwner(
                request(buildApp()).post(`/applications/${APPLICATION_ID}/oauth-clients`).send(payload)
            );
            expect(res.status).toBe(201);
            expect(clientService.createForApplication).toHaveBeenCalledWith(
                APPLICATION_ID,
                expect.objectContaining(payload)
            );
        });
    });

    describe("GET /applications/:id/oauth-providers", () => {
        it("rejects a non-owning authenticated user", async () => {
            const res = await asOtherUser(request(buildApp()).get(`/applications/${APPLICATION_ID}/oauth-providers`));
            expect(res.status).toBe(403);
            expect(clientOAuthProviderService.listForClient).not.toHaveBeenCalled();
        });

        it("allows the owning user", async () => {
            const res = await asOwner(request(buildApp()).get(`/applications/${APPLICATION_ID}/oauth-providers`));
            expect(res.status).toBe(200);
        });
    });

    describe("PUT /applications/:id/oauth-providers/:provider", () => {
        const payload = { providerClientId: "attacker-client-id", providerClientSecret: "attacker-secret" };

        it("rejects a non-owning authenticated user and never touches provider credentials", async () => {
            const res = await asOtherUser(
                request(buildApp()).put(`/applications/${APPLICATION_ID}/oauth-providers/google`).send(payload)
            );
            expect(res.status).toBe(403);
            expect(clientOAuthProviderService.upsertForClient).not.toHaveBeenCalled();
        });

        it("allows the owning user to configure their own provider credentials", async () => {
            const res = await asOwner(
                request(buildApp()).put(`/applications/${APPLICATION_ID}/oauth-providers/google`).send(payload)
            );
            expect(res.status).toBe(200);
            expect(clientOAuthProviderService.upsertForClient).toHaveBeenCalledWith(
                APPLICATION_ID,
                "google",
                payload.providerClientId,
                payload.providerClientSecret
            );
        });
    });

    describe("DELETE /applications/:id/oauth-providers/:provider", () => {
        it("rejects a non-owning authenticated user and never removes provider credentials", async () => {
            const res = await asOtherUser(
                request(buildApp()).delete(`/applications/${APPLICATION_ID}/oauth-providers/google`)
            );
            expect(res.status).toBe(403);
            expect(clientOAuthProviderService.removeForClient).not.toHaveBeenCalled();
        });

        it("allows the owning user to remove their own provider credentials", async () => {
            const res = await asOwner(
                request(buildApp()).delete(`/applications/${APPLICATION_ID}/oauth-providers/google`)
            );
            expect(res.status).toBe(200);
            expect(clientOAuthProviderService.removeForClient).toHaveBeenCalledWith(APPLICATION_ID, "google");
        });
    });

    describe("regression: sibling routes already protected by an inline ownership check are unaffected", () => {
        it("GET /applications/:id still 403s a non-owner (unchanged behavior)", async () => {
            const res = await asOtherUser(request(buildApp()).get(`/applications/${APPLICATION_ID}`));
            expect(res.status).toBe(403);
        });
    });

    describe('SEC-003 / TENANT-02: legacy role==="ADMIN" checks migrated to permissionService.isInternalAdmin', () => {
        it("GET /applications/:id — a non-owning internal admin (AdminUserRole-backed) is allowed through application.controller.ts's inline isOwner||isAdmin check", async () => {
            const res = await asAdmin(request(buildApp()).get(`/applications/${APPLICATION_ID}`));
            expect(res.status).toBe(200);
        });

        it("GET /applications — the admin-only listAll route now gates via requireInternalAdmin instead of the legacy requireAdmin", async () => {
            (applicationRepository.findAll as any).mockResolvedValue([OWNED_APPLICATION]);

            const nonAdminRes = await asOtherUser(request(buildApp()).get("/applications"));
            expect(nonAdminRes.status).toBe(403);

            const adminRes = await asAdmin(request(buildApp()).get("/applications"));
            expect(adminRes.status).toBe(200);
            expect(applicationRepository.findAll).toHaveBeenCalled();
        });
    });
});
