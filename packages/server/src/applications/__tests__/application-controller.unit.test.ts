import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Unit coverage for application.controller.ts through the real applications.routes.ts wiring,
 * real requireApplication middleware, real applicationService/applicationRepository, and a
 * mocked Prisma client. Audit, webhook, token and client services are mocked at the boundary.
 */

const { prismaMock, txMock } = vi.hoisted(() => ({
    txMock: { application: { create: vi.fn() }, oAuthClient: { create: vi.fn() } },
    prismaMock: {
        $transaction: vi.fn(),
        application: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), delete: vi.fn() },
        oAuthClient: { findMany: vi.fn(), deleteMany: vi.fn() },
        // Touched only by applicationRepository.purgeOne's transaction.
        authorizationCode: { deleteMany: vi.fn() },
        accessToken: { deleteMany: vi.fn() },
        refreshToken: { deleteMany: vi.fn() },
        userConsent: { deleteMany: vi.fn() },
        redirectUri: { deleteMany: vi.fn() },
        signingKey: { deleteMany: vi.fn() },
        webhookSubscription: { deleteMany: vi.fn() },
        apiKey: { deleteMany: vi.fn() },
        auditLog: { updateMany: vi.fn() },
        applicationOAuthProvider: { deleteMany: vi.fn() },
    },
}));

vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../../lib/redis.js", () => ({ redis: {} }));

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, res: any, next: any) => {
        const id = req.header("x-test-user-id");
        if (!id) {
            res.status(401).json({ error: "missing_session" });
            return;
        }
        req.user = { id, role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../admin-rbac/permission.service.js", () => ({
    permissionService: { isInternalAdmin: vi.fn(async (userId: string) => userId === "admin-1") },
}));

vi.mock("../../middleware/rate-limit.middleware.js", () => ({
    rateLimitByUser: () => (_req: any, _res: any, next: any) => next(),
    rateLimitByIp: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock("../../middleware/workspace.middleware.js", () => ({
    requireWorkspace: (req: any, res: any, next: any) => {
        const ws = req.header("x-workspace-id");
        if (!ws) {
            res.status(400).json({ error: "missing_workspace" });
            return;
        }
        req.workspaceId = ws;
        next();
    },
}));

vi.mock("../../clients/client.repository.js", () => ({
    clientRepository: { findAllByApplication: vi.fn() },
}));

vi.mock("../../clients/client.service.js", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../../clients/client.service.js")>();
    return {
        ...actual,
        clientService: {
            createForApplication: vi.fn(),
            sanitize: vi.fn((c: any) => ({ id: c.id, name: c.name })),
        },
    };
});

vi.mock("../../clients/client-oauth-provider.service.js", async (importOriginal) => {
    const actual = await importOriginal<typeof import("../../clients/client-oauth-provider.service.js")>();
    return {
        ...actual,
        clientOAuthProviderService: {
            ...actual.clientOAuthProviderService,
            createForClient: vi.fn(),
            listForClient: vi.fn(),
            upsertForClient: vi.fn(),
            removeForClient: vi.fn(),
        },
    };
});

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logApplicationCreated: vi.fn(),
        logApplicationUpdated: vi.fn(),
        logApplicationDeleted: vi.fn(),
        logApplicationSecurityPolicyUpdated: vi.fn(),
    },
}));

vi.mock("../../webhooks/webhooks.service.js", () => ({
    webhookService: { deliverEventForClient: vi.fn(), deliverEventForApplication: vi.fn() },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: { revokeAllTokensForClient: vi.fn() },
}));

import { applicationRoutes } from "../applications.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { clientRepository } from "../../clients/client.repository.js";
import { clientService } from "../../clients/client.service.js";
import { clientOAuthProviderService } from "../../clients/client-oauth-provider.service.js";
import { auditService } from "../../audit/audit.service.js";
import { webhookService } from "../../webhooks/webhooks.service.js";
import { tokenService } from "../../token/index.js";
import { permissionService } from "../../admin-rbac/permission.service.js";

const OWNER = "owner-1";
const OTHER = "other-1";
const ADMIN = "admin-1";
const NOW = new Date("2026-06-15T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

function app() {
    const a = express();
    a.use(express.json());
    a.use("/applications", applicationRoutes);
    a.use(errorMiddleware);
    return a;
}

const as = (userId: string) => (req: request.Test) =>
    req.set("x-test-user-id", userId).set("x-workspace-id", "ws-1").set("User-Agent", "tests");
const asOwner = as(OWNER);
const asOther = as(OTHER);
const asAdmin = as(ADMIN);

function application(overrides: Record<string, unknown> = {}) {
    return {
        id: "app-1",
        name: "Acme",
        ownerId: OWNER,
        workspaceId: "ws-1",
        isActive: true,
        deactivatedAt: null,
        signInMethods: "email",
        mfaEnabled: false,
        mfaPolicy: "OPTIONAL",
        passkeysEnabled: false,
        passkeysPolicy: "OPTIONAL",
        ...overrides,
    };
}

// findUnique serves both the full-row lookups and isOwner()'s `select: { ownerId }` lookup.
function setApplication(row: Record<string, unknown> | null) {
    prismaMock.application.findUnique.mockImplementation(async (args: any) => {
        if (!row || args.where.id !== row.id) return null;
        return args.select ? { ownerId: row.ownerId } : row;
    });
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    setApplication(application());
    prismaMock.$transaction.mockImplementation(async (fn: any) => fn(txMock));
    txMock.application.create.mockImplementation(async ({ data }: any) => ({ id: "app-new", ...data }));
    txMock.oAuthClient.create.mockImplementation(async ({ data }: any) => ({ id: "client-new", ...data }));
    (clientOAuthProviderService.listForClient as any).mockResolvedValue([]);
    (clientRepository.findAllByApplication as any).mockResolvedValue([]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("POST /applications — register", () => {
    it("rejects an invalid body with 400 and creates nothing", async () => {
        const res = await asOwner(request(app()).post("/applications").send({ name: "Acme" }));
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("validation_error");
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it("rejects provider credentials for a provider that is not a sign-in method", async () => {
        const res = await asOwner(
            request(app())
                .post("/applications")
                .send({
                    name: "Acme",
                    clientType: "PUBLIC",
                    signInMethods: "email",
                    oauthProviders: [{ provider: "google", providerClientId: "id", providerClientSecret: "secret" }],
                })
        );
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("unused_oauth_credentials");
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it("creates the application in the caller's workspace, stores provider credentials, audits, and flags still-missing providers", async () => {
        (clientOAuthProviderService.listForClient as any).mockResolvedValue([
            { provider: "google", callbackUrl: "https://cb" },
        ]);

        const res = await asOwner(
            request(app())
                .post("/applications")
                .send({
                    name: "Acme",
                    clientType: "CONFIDENTIAL",
                    signInMethods: "email google github",
                    oauthProviders: [{ provider: "google", providerClientId: "gid", providerClientSecret: "gsecret" }],
                })
        );

        expect(res.status).toBe(201);
        expect(txMock.application.create.mock.calls[0][0].data).toMatchObject({ ownerId: OWNER, workspaceId: "ws-1" });
        expect(clientOAuthProviderService.createForClient).toHaveBeenCalledWith("app-new", [
            { provider: "google", providerClientId: "gid", providerClientSecret: "gsecret" },
        ]);
        expect(auditService.logApplicationCreated).toHaveBeenCalledWith(OWNER, "app-new", expect.any(String), "tests");
        expect(webhookService.deliverEventForClient).toHaveBeenCalledWith("application.created", "client-new", {
            applicationId: "app-new",
            name: "Acme",
        });
        expect(res.body.clientSecret).toMatch(/^[0-9a-f]{64}$/);
        expect(res.body.defaultClient).toEqual({ id: "client-new", name: "Web" });
        expect(res.body.missingOAuthProviders).toEqual(["github"]);
        expect(res.body.oauthProviders).toEqual([{ provider: "google", callbackUrl: "https://cb" }]);
    });

    it("a PUBLIC client gets no secret and no provider rows are written when none are supplied", async () => {
        const res = await asOwner(request(app()).post("/applications").send({ name: "Acme", clientType: "PUBLIC" }));
        expect(res.status).toBe(201);
        expect(res.body).not.toHaveProperty("clientSecret");
        expect(clientOAuthProviderService.createForClient).not.toHaveBeenCalled();
        expect(res.body.missingOAuthProviders).toEqual([]);
    });

    it("requires a workspace", async () => {
        const res = await request(app())
            .post("/applications")
            .set("x-test-user-id", OWNER)
            .send({ name: "Acme", clientType: "PUBLIC" });
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("missing_workspace");
    });
});

describe("GET /applications/mine", () => {
    it("lists only the caller's applications in the active workspace", async () => {
        prismaMock.application.findMany.mockResolvedValue([]);
        const res = await asOwner(request(app()).get("/applications/mine"));
        expect(res.status).toBe(200);
        expect(prismaMock.application.findMany.mock.calls[0][0].where).toEqual({
            ownerId: OWNER,
            workspaceId: "ws-1",
            name: { not: "system" },
        });
    });

    it("forwards errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prismaMock.application.findMany.mockRejectedValue(new Error("db down"));
        const res = await asOwner(request(app()).get("/applications/mine"));
        expect(res.status).toBe(500);
    });
});

describe("GET /applications/:id", () => {
    it("returns 404 for an unknown application", async () => {
        const res = await asOwner(request(app()).get("/applications/nope"));
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("application_not_found");
    });

    it("returns 403 to a non-owner who is not an internal admin", async () => {
        const res = await asOther(request(app()).get("/applications/app-1"));
        expect(res.status).toBe(403);
        expect(permissionService.isInternalAdmin).toHaveBeenCalledWith(OTHER);
    });

    it("returns the application to its owner without consulting admin status", async () => {
        const res = await asOwner(request(app()).get("/applications/app-1"));
        expect(res.status).toBe(200);
        expect(res.body.id).toBe("app-1");
        expect(permissionService.isInternalAdmin).not.toHaveBeenCalled();
    });
});

describe("PUT /applications/:id", () => {
    it("rejects an invalid policy value with 400", async () => {
        const res = await asOwner(request(app()).put("/applications/app-1").send({ mfaPolicy: "SOMETIMES" }));
        expect(res.status).toBe(400);
        expect(prismaMock.application.update).not.toHaveBeenCalled();
    });

    it("rejects a non-owner with 403 and writes nothing", async () => {
        const res = await asOther(request(app()).put("/applications/app-1").send({ name: "pwned" }));
        expect(res.status).toBe(403);
        expect(prismaMock.application.update).not.toHaveBeenCalled();
        expect(auditService.logApplicationUpdated).not.toHaveBeenCalled();
    });

    it("audits a security-policy change with only the fields that actually changed", async () => {
        prismaMock.application.update.mockResolvedValue(
            application({ mfaEnabled: true, mfaPolicy: "REQUIRED", name: "Acme" })
        );

        const res = await asOwner(
            request(app())
                .put("/applications/app-1")
                .send({ mfaEnabled: true, mfaPolicy: "REQUIRED", passkeysEnabled: false })
        );

        expect(res.status).toBe(200);
        expect(auditService.logApplicationUpdated).toHaveBeenCalledWith(OWNER, "app-1", expect.any(String), "tests");
        expect(auditService.logApplicationSecurityPolicyUpdated).toHaveBeenCalledWith(
            OWNER,
            "app-1",
            {
                mfaEnabled: { from: false, to: true },
                mfaPolicy: { from: "OPTIONAL", to: "REQUIRED" },
            },
            expect.any(String),
            "tests"
        );
        expect(webhookService.deliverEventForApplication).toHaveBeenCalledWith("application.updated", "app-1", {
            applicationId: "app-1",
            name: "Acme",
        });
    });

    it("does not emit a security-policy audit event for a general-only update", async () => {
        prismaMock.application.update.mockResolvedValue(application({ name: "Renamed" }));
        const res = await asOwner(request(app()).put("/applications/app-1").send({ name: "Renamed" }));
        expect(res.status).toBe(200);
        expect(res.body.name).toBe("Renamed");
        expect(auditService.logApplicationSecurityPolicyUpdated).not.toHaveBeenCalled();
    });
});

describe("DELETE /applications/:id — deactivate", () => {
    it("returns 404 for an unknown application", async () => {
        const res = await asOwner(request(app()).delete("/applications/nope"));
        expect(res.status).toBe(404);
    });

    it("rejects a non-owner with 403 and revokes nothing", async () => {
        const res = await asOther(request(app()).delete("/applications/app-1"));
        expect(res.status).toBe(403);
        expect(prismaMock.application.update).not.toHaveBeenCalled();
        expect(tokenService.revokeAllTokensForClient).not.toHaveBeenCalled();
    });

    it("rejects an already-deactivated application with 400", async () => {
        setApplication(application({ isActive: false, deactivatedAt: NOW }));
        const res = await asOwner(request(app()).delete("/applications/app-1"));
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("already_deactivated");
    });

    it("deactivates, revokes tokens for every client, audits, and emits application.deleted", async () => {
        (clientRepository.findAllByApplication as any).mockResolvedValue([{ id: "c-1" }, { id: "c-2" }]);

        const res = await asOwner(request(app()).delete("/applications/app-1"));

        expect(res.status).toBe(200);
        expect(prismaMock.application.update).toHaveBeenCalledWith({
            where: { id: "app-1" },
            data: { isActive: false, deactivatedAt: NOW },
        });
        expect((tokenService.revokeAllTokensForClient as any).mock.calls).toEqual([["c-1"], ["c-2"]]);
        expect(auditService.logApplicationDeleted).toHaveBeenCalledWith(OWNER, "app-1", expect.any(String), "tests");
        expect(webhookService.deliverEventForApplication).toHaveBeenCalledWith("application.deleted", "app-1", {
            applicationId: "app-1",
        });
    });

    it("lets an internal admin deactivate an application they do not own", async () => {
        const res = await asAdmin(request(app()).delete("/applications/app-1"));
        expect(res.status).toBe(200);
    });
});

describe("DELETE /applications/:id/purge", () => {
    it("returns 404 for an unknown application", async () => {
        const res = await asOwner(request(app()).delete("/applications/nope/purge"));
        expect(res.status).toBe(404);
    });

    it("rejects a non-owner with 403", async () => {
        setApplication(application({ isActive: false, deactivatedAt: NOW }));
        const res = await asOther(request(app()).delete("/applications/app-1/purge"));
        expect(res.status).toBe(403);
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it("refuses to purge an application that is still active", async () => {
        const res = await asOwner(request(app()).delete("/applications/app-1/purge"));
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("not_deactivated");
        expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it("audit-logs the deletion before purging (so the entry exists before references are cleared)", async () => {
        setApplication(application({ isActive: false, deactivatedAt: NOW }));
        prismaMock.oAuthClient.findMany.mockResolvedValue([]);
        prismaMock.$transaction.mockResolvedValue([]);

        const res = await asOwner(request(app()).delete("/applications/app-1/purge"));

        expect(res.status).toBe(200);
        const logOrder = (auditService.logApplicationDeleted as any).mock.invocationCallOrder[0];
        const purgeOrder = prismaMock.$transaction.mock.invocationCallOrder[0];
        expect(logOrder).toBeLessThan(purgeOrder);
        expect(prismaMock.application.delete).toHaveBeenCalledWith({ where: { id: "app-1" } });
    });
});

describe("POST /applications/:id/activate", () => {
    it("returns 404 for an unknown application", async () => {
        const res = await asOwner(request(app()).post("/applications/nope/activate"));
        expect(res.status).toBe(404);
    });

    it("rejects a non-owner with 403", async () => {
        setApplication(application({ isActive: false, deactivatedAt: new Date(NOW.getTime() - DAY) }));
        const res = await asOther(request(app()).post("/applications/app-1/activate"));
        expect(res.status).toBe(403);
        expect(prismaMock.application.update).not.toHaveBeenCalled();
    });

    it("rejects an application that is already active", async () => {
        const res = await asOwner(request(app()).post("/applications/app-1/activate"));
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("already_active");
    });

    it("returns 410 once the 30-day retention window has elapsed", async () => {
        setApplication(application({ isActive: false, deactivatedAt: new Date(NOW.getTime() - 30 * DAY) }));
        const res = await asOwner(request(app()).post("/applications/app-1/activate"));
        expect(res.status).toBe(410);
        expect(res.body.error).toBe("retention_expired");
        expect(prismaMock.application.update).not.toHaveBeenCalled();
    });

    it("reactivates within the retention window, audits, and emits application.updated", async () => {
        setApplication(application({ isActive: false, deactivatedAt: new Date(NOW.getTime() - 29 * DAY) }));

        const res = await asOwner(request(app()).post("/applications/app-1/activate"));

        expect(res.status).toBe(200);
        expect(prismaMock.application.update).toHaveBeenCalledWith({
            where: { id: "app-1" },
            data: { isActive: true, deactivatedAt: null },
        });
        expect(auditService.logApplicationUpdated).toHaveBeenCalledWith(OWNER, "app-1", expect.any(String), "tests");
        expect(webhookService.deliverEventForApplication).toHaveBeenCalledWith("application.updated", "app-1", {
            applicationId: "app-1",
        });
    });
});

describe("OAuth clients under an application", () => {
    it("rejects a create request with no redirect URIs", async () => {
        const res = await asOwner(
            request(app()).post("/applications/app-1/oauth-clients").send({
                name: "iOS",
                platform: "ios",
                clientType: "PUBLIC",
                allowedScopes: "openid",
                redirectUris: [],
            })
        );
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("validation_error");
        expect(clientService.createForApplication).not.toHaveBeenCalled();
    });

    it("creates a PUBLIC client without returning any secret and audits the application update", async () => {
        (clientService.createForApplication as any).mockResolvedValue({
            client: { id: "c-9", name: "iOS" },
            rawSecret: undefined,
        });

        const res = await asOwner(
            request(app())
                .post("/applications/app-1/oauth-clients")
                .send({
                    name: "iOS",
                    platform: "ios",
                    clientType: "PUBLIC",
                    allowedScopes: "openid",
                    redirectUris: ["com.acme:/cb"],
                })
        );

        expect(res.status).toBe(201);
        expect(res.body).toEqual({ client: { id: "c-9", name: "iOS" } });
        expect(auditService.logApplicationUpdated).toHaveBeenCalledWith(OWNER, "app-1", expect.any(String), "tests");
    });

    it("returns the raw secret once for a CONFIDENTIAL client", async () => {
        (clientService.createForApplication as any).mockResolvedValue({
            client: { id: "c-9", name: "Backend" },
            rawSecret: "raw-secret",
        });
        const res = await asOwner(
            request(app())
                .post("/applications/app-1/oauth-clients")
                .send({
                    name: "Backend",
                    platform: "other",
                    clientType: "CONFIDENTIAL",
                    allowedScopes: "openid",
                    redirectUris: ["https://a/cb"],
                })
        );
        expect(res.status).toBe(201);
        expect(res.body.clientSecret).toBe("raw-secret");
    });

    it("forwards a creation failure as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        (clientService.createForApplication as any).mockRejectedValue(new Error("db down"));
        const res = await asOwner(
            request(app())
                .post("/applications/app-1/oauth-clients")
                .send({
                    name: "Backend",
                    platform: "other",
                    clientType: "CONFIDENTIAL",
                    allowedScopes: "openid",
                    redirectUris: ["https://a/cb"],
                })
        );
        expect(res.status).toBe(500);
    });

    it("listing forwards errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        (clientRepository.findAllByApplication as any).mockRejectedValue(new Error("db down"));
        const res = await asOwner(request(app()).get("/applications/app-1/oauth-clients"));
        expect(res.status).toBe(500);
    });

    it("the system application is never reachable through application-scoped routes", async () => {
        setApplication(application({ name: "system" }));
        const res = await asOwner(request(app()).get("/applications/app-1/oauth-clients"));
        expect(res.status).toBe(404);
        expect(clientRepository.findAllByApplication).not.toHaveBeenCalled();
    });
});

describe("OAuth provider credentials", () => {
    it("lists the configured providers", async () => {
        (clientOAuthProviderService.listForClient as any).mockResolvedValue([{ provider: "github" }]);
        const res = await asOwner(request(app()).get("/applications/app-1/oauth-providers"));
        expect(res.status).toBe(200);
        expect(res.body).toEqual([{ provider: "github" }]);
    });

    it("listing forwards errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        (clientOAuthProviderService.listForClient as any).mockRejectedValue(new Error("db down"));
        const res = await asOwner(request(app()).get("/applications/app-1/oauth-providers"));
        expect(res.status).toBe(500);
    });

    it("upsert rejects an unsupported provider", async () => {
        const res = await asOwner(
            request(app())
                .put("/applications/app-1/oauth-providers/facebook")
                .send({ providerClientId: "a", providerClientSecret: "b" })
        );
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("invalid_provider");
        expect(clientOAuthProviderService.upsertForClient).not.toHaveBeenCalled();
    });

    it("upsert requires both the provider client id and secret", async () => {
        const res = await asOwner(
            request(app()).put("/applications/app-1/oauth-providers/google").send({ providerClientId: "a" })
        );
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("validation_error");
        expect(clientOAuthProviderService.upsertForClient).not.toHaveBeenCalled();
    });

    it("upsert adds the provider as a sign-in method when it was not one yet", async () => {
        const res = await asOwner(
            request(app())
                .put("/applications/app-1/oauth-providers/google")
                .send({ providerClientId: "gid", providerClientSecret: "gsec" })
        );
        expect(res.status).toBe(200);
        expect(prismaMock.application.update).toHaveBeenCalledWith({
            where: { id: "app-1" },
            data: { signInMethods: "email google" },
        });
        expect(auditService.logApplicationUpdated).toHaveBeenCalled();
    });

    it("upsert leaves sign-in methods untouched when the provider is already enabled", async () => {
        setApplication(application({ signInMethods: "email google" }));
        await asOwner(
            request(app())
                .put("/applications/app-1/oauth-providers/google")
                .send({ providerClientId: "gid", providerClientSecret: "gsec" })
        );
        expect(clientOAuthProviderService.upsertForClient).toHaveBeenCalledWith("app-1", "google", "gid", "gsec");
        expect(prismaMock.application.update).not.toHaveBeenCalled();
    });

    it("upsert returns 404 if the application disappears between the access check and the write", async () => {
        prismaMock.application.findUnique.mockResolvedValueOnce(application()).mockResolvedValueOnce(null);
        const res = await asOwner(
            request(app())
                .put("/applications/app-1/oauth-providers/google")
                .send({ providerClientId: "gid", providerClientSecret: "gsec" })
        );
        expect(res.status).toBe(404);
        expect(clientOAuthProviderService.upsertForClient).not.toHaveBeenCalled();
    });

    it("remove rejects an unsupported provider", async () => {
        const res = await asOwner(request(app()).delete("/applications/app-1/oauth-providers/facebook"));
        expect(res.status).toBe(400);
        expect(clientOAuthProviderService.removeForClient).not.toHaveBeenCalled();
    });

    it("remove falls back to email when the removed provider was the only sign-in method", async () => {
        setApplication(application({ signInMethods: "github" }));
        const res = await asOwner(request(app()).delete("/applications/app-1/oauth-providers/github"));
        expect(res.status).toBe(200);
        expect(prismaMock.application.update).toHaveBeenCalledWith({
            where: { id: "app-1" },
            data: { signInMethods: "email" },
        });
    });

    it("remove keeps the other sign-in methods", async () => {
        setApplication(application({ signInMethods: "email google github" }));
        await asOwner(request(app()).delete("/applications/app-1/oauth-providers/google"));
        expect(prismaMock.application.update).toHaveBeenCalledWith({
            where: { id: "app-1" },
            data: { signInMethods: "email github" },
        });
    });

    it("remove does not rewrite sign-in methods when the provider was not enabled", async () => {
        await asOwner(request(app()).delete("/applications/app-1/oauth-providers/google"));
        expect(clientOAuthProviderService.removeForClient).toHaveBeenCalledWith("app-1", "google");
        expect(prismaMock.application.update).not.toHaveBeenCalled();
        expect(auditService.logApplicationUpdated).toHaveBeenCalled();
    });

    it("remove returns 404 if the application disappears between the access check and the write", async () => {
        prismaMock.application.findUnique.mockResolvedValueOnce(application()).mockResolvedValueOnce(null);
        const res = await asOwner(request(app()).delete("/applications/app-1/oauth-providers/google"));
        expect(res.status).toBe(404);
        expect(clientOAuthProviderService.removeForClient).not.toHaveBeenCalled();
    });
});

describe("GET /applications (internal admins only)", () => {
    it("forwards errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prismaMock.application.findMany.mockRejectedValue(new Error("db down"));
        const res = await asAdmin(request(app()).get("/applications"));
        expect(res.status).toBe(500);
    });
});
