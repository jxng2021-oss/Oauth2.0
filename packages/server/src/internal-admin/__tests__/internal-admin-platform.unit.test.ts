import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Unit coverage for the non-Users internal-admin surface (applications, OAuth clients,
 * workspaces, plans, administrators, API keys, emails, sessions, signing keys, audit logs,
 * dashboard/system endpoints and /me). Runs the real router, controllers and internal-admin
 * services against a mocked Prisma client and mocked outbound services.
 */

const { prismaMock, granted, redisMock } = vi.hoisted(() => ({
    granted: new Set<string>(),
    redisMock: { ping: vi.fn() },
    prismaMock: {
        $queryRaw: vi.fn(),
        user: { findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn() },
        application: { findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
        oAuthClient: { findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
        workspace: { findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn(), delete: vi.fn() },
        auditLog: { findMany: vi.fn(), count: vi.fn() },
        adminAuditLog: { findMany: vi.fn(), count: vi.fn() },
        adminUserRole: { findMany: vi.fn(), upsert: vi.fn(), delete: vi.fn() },
        adminRole: { findMany: vi.fn(), findUnique: vi.fn() },
        apiKey: { findMany: vi.fn(), count: vi.fn(), update: vi.fn() },
        userSession: { findMany: vi.fn(), count: vi.fn(), findUniqueOrThrow: vi.fn() },
        signingKey: { findMany: vi.fn(), count: vi.fn() },
        accessToken: { count: vi.fn() },
        plan: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
        planFeatureValue: { upsert: vi.fn() },
    },
}));

vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../../lib/redis.js", () => ({ redis: redisMock }));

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
    permissionService: {
        isInternalAdmin: vi.fn(async (userId: string) => userId.startsWith("admin")),
        hasPermission: vi.fn(async (_userId: string, name: string) => granted.has(name)),
        getUserAdminRoles: vi.fn(),
        getUserPermissionNames: vi.fn(),
    },
}));

vi.mock("../../admin-rbac/admin-audit.service.js", () => ({
    adminAuditService: { logAdminEvent: vi.fn() },
}));

vi.mock("../../session/session.service.js", () => ({
    sessionService: { getUserSessions: vi.fn(), revokeAllUserSessions: vi.fn(), revokeSessionByToken: vi.fn() },
}));

vi.mock("../../security/security-revocation.service.js", () => ({
    securityRevocationService: { revokeAllForUser: vi.fn() },
}));

vi.mock("../../users/user.service.js", () => ({
    userServices: { requestPasswordReset: vi.fn() },
}));

vi.mock("../../email/email.service.js", () => ({
    emailService: { SendVerificationEmail: vi.fn(), sendManualAdminEmail: vi.fn() },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: { revokeAllTokensForApplication: vi.fn(), revokeAllTokensForClient: vi.fn() },
}));

vi.mock("../../keys/key.service.js", () => ({
    keyService: { rotateKeys: vi.fn(), revokeKey: vi.fn() },
}));

vi.mock("../../metrics/metrics.service.js", () => ({
    metricsService: { getMetrics: vi.fn(() => ({ requests: 42 })) },
}));

vi.mock("../../clients/client.repository.js", () => ({
    clientRepository: { findByClientId: vi.fn() },
}));

import { internalAdminRoutes } from "../internal-admin.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { adminAuditService } from "../../admin-rbac/admin-audit.service.js";
import { permissionService } from "../../admin-rbac/permission.service.js";
import { sessionService } from "../../session/session.service.js";
import { emailService } from "../../email/email.service.js";
import { tokenService } from "../../token/index.js";
import { keyService } from "../../keys/key.service.js";
import { clientRepository } from "../../clients/client.repository.js";
import { ADMIN_PERMISSIONS } from "../../admin-rbac/permissions.catalog.js";

const ADMIN_ID = "admin-1";
const NOW = new Date("2026-06-15T12:00:00Z");

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/internal-admin", internalAdminRoutes);
    app.use(errorMiddleware);
    return app;
}

function asAdmin(req: request.Test) {
    return req.set("x-test-user-id", ADMIN_ID).set("User-Agent", "admin-tests");
}

function grant(...names: string[]) {
    for (const n of names) granted.add(n);
}

function silenceConsoleError() {
    vi.spyOn(console, "error").mockImplementation(() => {});
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.restoreAllMocks();
    granted.clear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
});

afterEach(() => {
    vi.useRealTimers();
});

describe("GET /internal-admin/me", () => {
    it("returns the caller's roles and flattened permission names and logs ADMIN_LOGIN", async () => {
        (permissionService.getUserAdminRoles as any).mockResolvedValue([{ id: "r-1", name: "SUPER_ADMIN" }]);
        (permissionService.getUserPermissionNames as any).mockResolvedValue(
            new Set(["authcore.users.read", "authcore.users.update"])
        );

        const res = await asAdmin(request(buildApp()).get("/internal-admin/me"));

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            roles: [{ id: "r-1", name: "SUPER_ADMIN" }],
            permissions: ["authcore.users.read", "authcore.users.update"],
        });
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "ADMIN_LOGIN",
                actorId: ADMIN_ID,
                userAgent: "admin-tests",
            })
        );
    });

    it("is unreachable for a non-admin user", async () => {
        const res = await request(buildApp()).get("/internal-admin/me").set("x-test-user-id", "developer-1");
        expect(res.status).toBe(403);
        expect(adminAuditService.logAdminEvent).not.toHaveBeenCalled();
    });

    it("forwards a lookup failure to the error handler", async () => {
        silenceConsoleError();
        (permissionService.getUserAdminRoles as any).mockRejectedValue(new Error("db down"));
        (permissionService.getUserPermissionNames as any).mockResolvedValue(new Set());
        const res = await asAdmin(request(buildApp()).get("/internal-admin/me"));
        expect(res.status).toBe(500);
    });
});

describe("Applications", () => {
    beforeEach(() =>
        grant("authcore.applications.read", "authcore.applications.update", "authcore.applications.delete")
    );

    it("list paginates and applies a case-insensitive name search to both rows and count", async () => {
        prismaMock.application.findMany.mockResolvedValue([{ id: "app-1" }]);
        prismaMock.application.count.mockResolvedValue(41);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/applications?page=2&limit=20&search=Acme"));

        expect(res.status).toBe(200);
        const where = { name: { contains: "Acme", mode: "insensitive" } };
        expect(prismaMock.application.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where, skip: 20, take: 20 })
        );
        expect(prismaMock.application.count).toHaveBeenCalledWith({ where });
        expect(res.body).toEqual({
            applications: [{ id: "app-1" }],
            pagination: { page: 2, limit: 20, total: 41, pages: 3 },
        });
    });

    it("list without search uses an empty filter", async () => {
        prismaMock.application.findMany.mockResolvedValue([]);
        prismaMock.application.count.mockResolvedValue(0);
        await asAdmin(request(buildApp()).get("/internal-admin/applications"));
        expect(prismaMock.application.count).toHaveBeenCalledWith({ where: {} });
    });

    it("detail returns 404 application_not_found for an unknown id", async () => {
        prismaMock.application.findUnique.mockResolvedValue(null);
        const res = await asAdmin(request(buildApp()).get("/internal-admin/applications/nope"));
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("application_not_found");
    });

    it("detail returns the application with owner, workspace and clients", async () => {
        prismaMock.application.findUnique.mockResolvedValue({ id: "app-1", name: "Acme" });
        const res = await asAdmin(request(buildApp()).get("/internal-admin/applications/app-1"));
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ id: "app-1", name: "Acme" });
        expect(prismaMock.application.findUnique).toHaveBeenCalledWith(
            expect.objectContaining({ where: { id: "app-1" } })
        );
    });

    it("enable sets isActive and clears deactivatedAt, audit-logged as APPLICATION_ENABLED", async () => {
        prismaMock.application.update.mockResolvedValue({ id: "app-1", isActive: true });

        const res = await asAdmin(request(buildApp()).post("/internal-admin/applications/app-1/enable"));

        expect(res.status).toBe(200);
        expect(prismaMock.application.update).toHaveBeenCalledWith({
            where: { id: "app-1" },
            data: { isActive: true, deactivatedAt: null },
        });
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "APPLICATION_ENABLED",
                targetResourceType: "APPLICATION",
                targetResourceId: "app-1",
            })
        );
        expect(tokenService.revokeAllTokensForApplication).not.toHaveBeenCalled();
    });

    it("disable stamps deactivatedAt with the current time", async () => {
        prismaMock.application.update.mockResolvedValue({ id: "app-1", isActive: false });
        (tokenService.revokeAllTokensForApplication as any).mockResolvedValue({ refreshTokensRevoked: 0 });

        await asAdmin(request(buildApp()).post("/internal-admin/applications/app-1/disable"));

        expect(prismaMock.application.update).toHaveBeenCalledWith({
            where: { id: "app-1" },
            data: { isActive: false, deactivatedAt: NOW },
        });
    });

    it("delete removes the application and records it with metadata.deleted", async () => {
        prismaMock.application.delete.mockResolvedValue({});

        const res = await asAdmin(request(buildApp()).delete("/internal-admin/applications/app-1"));

        expect(res.status).toBe(200);
        expect(prismaMock.application.delete).toHaveBeenCalledWith({ where: { id: "app-1" } });
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                targetResourceId: "app-1",
                metadata: { deleted: true },
                outcome: "SUCCESS",
            })
        );
    });

    it("delete is denied without authcore.applications.delete", async () => {
        granted.delete("authcore.applications.delete");
        const res = await asAdmin(request(buildApp()).delete("/internal-admin/applications/app-1"));
        expect(res.status).toBe(403);
        expect(prismaMock.application.delete).not.toHaveBeenCalled();
    });

    it.each([
        ["get", "/internal-admin/applications"],
        ["get", "/internal-admin/applications/app-1"],
        ["post", "/internal-admin/applications/app-1/enable"],
        ["delete", "/internal-admin/applications/app-1"],
    ] as const)("%s %s forwards database errors as 500", async (method, path) => {
        silenceConsoleError();
        const boom = new Error("db down");
        prismaMock.application.findMany.mockRejectedValue(boom);
        prismaMock.application.count.mockRejectedValue(boom);
        prismaMock.application.findUnique.mockRejectedValue(boom);
        prismaMock.application.update.mockRejectedValue(boom);
        prismaMock.application.delete.mockRejectedValue(boom);
        const res = await asAdmin((request(buildApp()) as any)[method](path));
        expect(res.status).toBe(500);
        expect(adminAuditService.logAdminEvent).not.toHaveBeenCalled();
    });
});

describe("OAuth clients", () => {
    beforeEach(() =>
        grant("authcore.oauth_clients.read", "authcore.oauth_clients.update", "authcore.oauth_clients.delete")
    );

    it("list paginates across every client platform-wide", async () => {
        prismaMock.oAuthClient.findMany.mockResolvedValue([{ id: "c-1" }]);
        prismaMock.oAuthClient.count.mockResolvedValue(1);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/oauth-clients?page=1&limit=5"));

        expect(res.status).toBe(200);
        expect(prismaMock.oAuthClient.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 0, take: 5 }));
        expect(res.body.pagination).toEqual({ page: 1, limit: 5, total: 1, pages: 1 });
    });

    it("detail returns 404 oauth_client_not_found when the client does not exist", async () => {
        (clientRepository.findByClientId as any).mockResolvedValue(null);
        const res = await asAdmin(request(buildApp()).get("/internal-admin/oauth-clients/c-x"));
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("oauth_client_not_found");
    });

    it("detail returns the client record", async () => {
        (clientRepository.findByClientId as any).mockResolvedValue({ id: "c-1", name: "Web" });
        const res = await asAdmin(request(buildApp()).get("/internal-admin/oauth-clients/c-1"));
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ id: "c-1", name: "Web" });
    });

    it("enable flips enabled=true on the client", async () => {
        prismaMock.oAuthClient.update.mockResolvedValue({ id: "c-1", enabled: true });
        const res = await asAdmin(request(buildApp()).post("/internal-admin/oauth-clients/c-1/enable"));
        expect(res.status).toBe(200);
        expect(prismaMock.oAuthClient.update).toHaveBeenCalledWith({ where: { id: "c-1" }, data: { enabled: true } });
        expect(res.body).toEqual({ message: "OAuth client enabled", client: { id: "c-1", enabled: true } });
        expect(tokenService.revokeAllTokensForClient).not.toHaveBeenCalled();
    });

    it("refresh-rotation returns 404 client_not_found for an unknown client and never updates", async () => {
        prismaMock.oAuthClient.findUnique.mockResolvedValue(null);
        const res = await asAdmin(
            request(buildApp())
                .post("/internal-admin/oauth-clients/c-x/refresh-rotation")
                .send({ refreshRotationEnabled: true, reason: "incident" })
        );
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("client_not_found");
        expect(prismaMock.oAuthClient.update).not.toHaveBeenCalled();
        expect(adminAuditService.logAdminEvent).not.toHaveBeenCalled();
    });

    it("delete removes the client and audit-logs OAUTH_CLIENT_DELETED", async () => {
        prismaMock.oAuthClient.delete.mockResolvedValue({});
        const res = await asAdmin(request(buildApp()).delete("/internal-admin/oauth-clients/c-1"));
        expect(res.status).toBe(200);
        expect(prismaMock.oAuthClient.delete).toHaveBeenCalledWith({ where: { id: "c-1" } });
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "OAUTH_CLIENT_DELETED",
                targetResourceType: "OAUTH_CLIENT",
                targetResourceId: "c-1",
            })
        );
    });

    it.each([
        ["get", "/internal-admin/oauth-clients"],
        ["get", "/internal-admin/oauth-clients/c-1"],
        ["post", "/internal-admin/oauth-clients/c-1/enable"],
        ["delete", "/internal-admin/oauth-clients/c-1"],
    ] as const)("%s %s forwards errors as 500", async (method, path) => {
        silenceConsoleError();
        const boom = new Error("db down");
        prismaMock.oAuthClient.findMany.mockRejectedValue(boom);
        prismaMock.oAuthClient.count.mockRejectedValue(boom);
        prismaMock.oAuthClient.update.mockRejectedValue(boom);
        prismaMock.oAuthClient.delete.mockRejectedValue(boom);
        (clientRepository.findByClientId as any).mockRejectedValue(boom);
        const res = await asAdmin((request(buildApp()) as any)[method](path));
        expect(res.status).toBe(500);
    });
});

describe("Workspaces", () => {
    beforeEach(() => grant("authcore.workspaces.read", "authcore.workspaces.delete"));

    it("list applies the name search and paginates", async () => {
        prismaMock.workspace.findMany.mockResolvedValue([]);
        prismaMock.workspace.count.mockResolvedValue(0);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/workspaces?search=ops&limit=10&page=2"));

        expect(res.status).toBe(200);
        const where = { name: { contains: "ops", mode: "insensitive" } };
        expect(prismaMock.workspace.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where, skip: 10, take: 10 })
        );
        expect(res.body.pagination).toEqual({ page: 2, limit: 10, total: 0, pages: 0 });
    });

    it("list without search counts every workspace", async () => {
        prismaMock.workspace.findMany.mockResolvedValue([]);
        prismaMock.workspace.count.mockResolvedValue(0);
        await asAdmin(request(buildApp()).get("/internal-admin/workspaces"));
        expect(prismaMock.workspace.count).toHaveBeenCalledWith({ where: {} });
    });

    it("detail returns 404 workspace_not_found for an unknown workspace", async () => {
        prismaMock.workspace.findUnique.mockResolvedValue(null);
        const res = await asAdmin(request(buildApp()).get("/internal-admin/workspaces/ws-x"));
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("workspace_not_found");
    });

    it("detail returns the workspace", async () => {
        prismaMock.workspace.findUnique.mockResolvedValue({ id: "ws-1", name: "Ops" });
        const res = await asAdmin(request(buildApp()).get("/internal-admin/workspaces/ws-1"));
        expect(res.status).toBe(200);
        expect(res.body.name).toBe("Ops");
    });

    it("delete removes the workspace and audit-logs WORKSPACE_DELETED", async () => {
        prismaMock.workspace.delete.mockResolvedValue({});
        const res = await asAdmin(request(buildApp()).delete("/internal-admin/workspaces/ws-1"));
        expect(res.status).toBe(200);
        expect(prismaMock.workspace.delete).toHaveBeenCalledWith({ where: { id: "ws-1" } });
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "WORKSPACE_DELETED",
                targetResourceType: "WORKSPACE",
                targetResourceId: "ws-1",
            })
        );
    });

    it.each([
        ["get", "/internal-admin/workspaces"],
        ["get", "/internal-admin/workspaces/ws-1"],
        ["delete", "/internal-admin/workspaces/ws-1"],
    ] as const)("%s %s forwards errors as 500 without auditing", async (method, path) => {
        silenceConsoleError();
        const boom = new Error("db down");
        prismaMock.workspace.findMany.mockRejectedValue(boom);
        prismaMock.workspace.count.mockRejectedValue(boom);
        prismaMock.workspace.findUnique.mockRejectedValue(boom);
        prismaMock.workspace.delete.mockRejectedValue(boom);
        const res = await asAdmin((request(buildApp()) as any)[method](path));
        expect(res.status).toBe(500);
        expect(adminAuditService.logAdminEvent).not.toHaveBeenCalled();
    });
});

describe("Plans", () => {
    const plan = { id: "plan-pro", key: "pro", priceMonthly: 1000, priceAnnual: 10000 };

    it("list requires authcore.billing.read", async () => {
        const res = await asAdmin(request(buildApp()).get("/internal-admin/plans"));
        expect(res.status).toBe(403);
        expect(prismaMock.plan.findMany).not.toHaveBeenCalled();
    });

    it("list returns every plan with features, ordered by sortOrder", async () => {
        grant("authcore.billing.read");
        prismaMock.plan.findMany.mockResolvedValue([{ ...plan, featureValues: [] }]);
        const res = await asAdmin(request(buildApp()).get("/internal-admin/plans"));
        expect(res.status).toBe(200);
        expect(prismaMock.plan.findMany).toHaveBeenCalledWith({
            orderBy: { sortOrder: "asc" },
            include: { featureValues: true },
        });
        expect(res.body).toEqual([{ ...plan, featureValues: [] }]);
    });

    it("update requires authcore.billing.manage (read alone is not enough)", async () => {
        grant("authcore.billing.read");
        const res = await asAdmin(request(buildApp()).put("/internal-admin/plans/plan-pro").send({ priceMonthly: 1 }));
        expect(res.status).toBe(403);
        expect(prismaMock.plan.update).not.toHaveBeenCalled();
    });

    it("update rejects a non-integer price with 400 validation_error", async () => {
        grant("authcore.billing.manage");
        const res = await asAdmin(
            request(buildApp()).put("/internal-admin/plans/plan-pro").send({ priceMonthly: 9.99 })
        );
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("validation_error");
        expect(prismaMock.plan.findUnique).not.toHaveBeenCalled();
    });

    it("update returns 404 plan_not_found for an unknown plan", async () => {
        grant("authcore.billing.manage");
        prismaMock.plan.findUnique.mockResolvedValue(null);
        const res = await asAdmin(request(buildApp()).put("/internal-admin/plans/nope").send({ priceMonthly: 5 }));
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("plan_not_found");
        expect(adminAuditService.logAdminEvent).not.toHaveBeenCalled();
    });

    it("update keeps the existing annual price when only the monthly price changes, upserts features, and audit-logs PLAN_UPDATED", async () => {
        grant("authcore.billing.manage");
        prismaMock.plan.findUnique
            .mockResolvedValueOnce(plan)
            .mockResolvedValueOnce({
                ...plan,
                priceMonthly: 1500,
                featureValues: [{ featureKey: "mau", value: "10k" }],
            });

        const res = await asAdmin(
            request(buildApp())
                .put("/internal-admin/plans/plan-pro")
                .send({ priceMonthly: 1500, features: { mau: "10k", sso: "yes" } })
        );

        expect(res.status).toBe(200);
        expect(prismaMock.plan.update).toHaveBeenCalledWith({
            where: { id: "plan-pro" },
            data: { priceMonthly: 1500, priceAnnual: 10000 },
        });
        expect(prismaMock.planFeatureValue.upsert).toHaveBeenCalledTimes(2);
        expect(prismaMock.planFeatureValue.upsert).toHaveBeenCalledWith({
            where: { planId_featureKey: { planId: "plan-pro", featureKey: "sso" } },
            update: { value: "yes" },
            create: { planId: "plan-pro", featureKey: "sso", value: "yes" },
        });
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "PLAN_UPDATED",
                targetResourceType: "PLAN",
                targetResourceId: "plan-pro",
            })
        );
        expect(res.body.priceMonthly).toBe(1500);
    });

    it("update can clear the annual price to null while keeping the monthly price", async () => {
        grant("authcore.billing.manage");
        prismaMock.plan.findUnique.mockResolvedValueOnce(plan).mockResolvedValueOnce(plan);
        await asAdmin(request(buildApp()).put("/internal-admin/plans/plan-pro").send({ priceAnnual: null }));
        expect(prismaMock.plan.update).toHaveBeenCalledWith({
            where: { id: "plan-pro" },
            data: { priceMonthly: 1000, priceAnnual: null },
        });
    });

    it("update with only features never touches pricing", async () => {
        grant("authcore.billing.manage");
        prismaMock.plan.findUnique.mockResolvedValueOnce(plan).mockResolvedValueOnce(plan);
        await asAdmin(
            request(buildApp())
                .put("/internal-admin/plans/plan-pro")
                .send({ features: { mau: "1k" } })
        );
        expect(prismaMock.plan.update).not.toHaveBeenCalled();
        expect(prismaMock.planFeatureValue.upsert).toHaveBeenCalledTimes(1);
    });

    it("list forwards errors as 500", async () => {
        grant("authcore.billing.read");
        silenceConsoleError();
        prismaMock.plan.findMany.mockRejectedValue(new Error("db down"));
        const res = await asAdmin(request(buildApp()).get("/internal-admin/plans"));
        expect(res.status).toBe(500);
    });
});

describe("Administrators", () => {
    beforeEach(() => grant("authcore.admins.read", "authcore.admins.manage"));

    it("list groups role grants by user, keeping every role a user holds", async () => {
        const alice = { id: "u-a", email: "a@example.com" };
        const bob = { id: "u-b", email: "b@example.com" };
        prismaMock.adminUserRole.findMany.mockResolvedValue([
            { user: alice, role: { id: "r-1", name: "SUPER_ADMIN" } },
            { user: bob, role: { id: "r-2", name: "SUPPORT_ADMIN" } },
            { user: alice, role: { id: "r-3", name: "READ_ONLY_ADMIN" } },
        ]);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/administrators"));

        expect(res.status).toBe(200);
        expect(res.body).toEqual([
            {
                user: alice,
                roles: [
                    { id: "r-1", name: "SUPER_ADMIN" },
                    { id: "r-3", name: "READ_ONLY_ADMIN" },
                ],
            },
            { user: bob, roles: [{ id: "r-2", name: "SUPPORT_ADMIN" }] },
        ]);
    });

    it("roles lists every admin role with its permissions, ordered by name", async () => {
        prismaMock.adminRole.findMany.mockResolvedValue([{ id: "r-1", name: "SUPER_ADMIN", permissions: [] }]);
        const res = await asAdmin(request(buildApp()).get("/internal-admin/administrators/roles"));
        expect(res.status).toBe(200);
        expect(prismaMock.adminRole.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ orderBy: { name: "asc" } })
        );
        expect(res.body[0].name).toBe("SUPER_ADMIN");
    });

    it("permissions returns the static permission catalog", async () => {
        const res = await asAdmin(request(buildApp()).get("/internal-admin/administrators/permissions"));
        expect(res.status).toBe(200);
        expect(res.body).toEqual(ADMIN_PERMISSIONS);
    });

    it("assign rejects a body missing roleId with 400", async () => {
        const res = await asAdmin(
            request(buildApp()).post("/internal-admin/administrators/roles/assign").send({ userId: "u-1" })
        );
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("validation_error");
        expect(prismaMock.adminUserRole.upsert).not.toHaveBeenCalled();
    });

    it("assign returns 404 user_not_found for an unknown user", async () => {
        prismaMock.user.findUnique.mockResolvedValue(null);
        prismaMock.adminRole.findUnique.mockResolvedValue({ id: "r-1" });
        const res = await asAdmin(
            request(buildApp())
                .post("/internal-admin/administrators/roles/assign")
                .send({ userId: "u-x", roleId: "r-1" })
        );
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("user_not_found");
        expect(prismaMock.adminUserRole.upsert).not.toHaveBeenCalled();
    });

    it("assign returns 404 role_not_found for an unknown role", async () => {
        prismaMock.user.findUnique.mockResolvedValue({ id: "u-1" });
        prismaMock.adminRole.findUnique.mockResolvedValue(null);
        const res = await asAdmin(
            request(buildApp())
                .post("/internal-admin/administrators/roles/assign")
                .send({ userId: "u-1", roleId: "r-x" })
        );
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("role_not_found");
    });

    it("assign upserts the grant (idempotent), records who assigned it, and audit-logs ROLE_ASSIGNED", async () => {
        prismaMock.user.findUnique.mockResolvedValue({ id: "u-1" });
        prismaMock.adminRole.findUnique.mockResolvedValue({ id: "r-1" });

        const res = await asAdmin(
            request(buildApp())
                .post("/internal-admin/administrators/roles/assign")
                .send({ userId: "u-1", roleId: "r-1" })
        );

        expect(res.status).toBe(200);
        expect(prismaMock.adminUserRole.upsert).toHaveBeenCalledWith({
            where: { userId_roleId: { userId: "u-1", roleId: "r-1" } },
            update: {},
            create: { userId: "u-1", roleId: "r-1", assignedBy: ADMIN_ID },
        });
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "ROLE_ASSIGNED",
                actorId: ADMIN_ID,
                targetUserId: "u-1",
                targetResourceType: "ADMIN_ROLE",
                targetResourceId: "r-1",
            })
        );
    });

    it("assign is denied to an admin with only authcore.admins.read", async () => {
        granted.delete("authcore.admins.manage");
        const res = await asAdmin(
            request(buildApp())
                .post("/internal-admin/administrators/roles/assign")
                .send({ userId: "u-1", roleId: "r-1" })
        );
        expect(res.status).toBe(403);
        expect(prismaMock.adminUserRole.upsert).not.toHaveBeenCalled();
    });

    it("remove deletes exactly the (user, role) grant and audit-logs ROLE_REMOVED", async () => {
        const res = await asAdmin(request(buildApp()).delete("/internal-admin/administrators/u-1/roles/r-1"));
        expect(res.status).toBe(200);
        expect(prismaMock.adminUserRole.delete).toHaveBeenCalledWith({
            where: { userId_roleId: { userId: "u-1", roleId: "r-1" } },
        });
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "ROLE_REMOVED",
                targetUserId: "u-1",
                targetResourceId: "r-1",
            })
        );
    });

    it.each([
        ["get", "/internal-admin/administrators"],
        ["get", "/internal-admin/administrators/roles"],
        ["delete", "/internal-admin/administrators/u-1/roles/r-1"],
    ] as const)("%s %s forwards errors as 500", async (method, path) => {
        silenceConsoleError();
        const boom = new Error("db down");
        prismaMock.adminUserRole.findMany.mockRejectedValue(boom);
        prismaMock.adminRole.findMany.mockRejectedValue(boom);
        prismaMock.adminUserRole.delete.mockRejectedValue(boom);
        const res = await asAdmin((request(buildApp()) as any)[method](path));
        expect(res.status).toBe(500);
        expect(adminAuditService.logAdminEvent).not.toHaveBeenCalled();
    });
});

describe("API keys (platform-wide)", () => {
    beforeEach(() => grant("authcore.api_keys.manage"));

    it("list paginates with defaults page=1 limit=50 and never selects the key hash", async () => {
        prismaMock.apiKey.findMany.mockResolvedValue([]);
        prismaMock.apiKey.count.mockResolvedValue(120);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/api-keys"));

        expect(res.status).toBe(200);
        const args = prismaMock.apiKey.findMany.mock.calls[0][0];
        expect(args.skip).toBe(0);
        expect(args.take).toBe(50);
        expect(args.select).not.toHaveProperty("keyHash");
        expect(res.body.pagination).toEqual({ page: 1, limit: 50, total: 120, pages: 3 });
    });

    it("revoke stamps revokedAt with the current time", async () => {
        prismaMock.apiKey.update.mockResolvedValue({ id: "k-1", revokedAt: NOW });
        const res = await asAdmin(request(buildApp()).post("/internal-admin/api-keys/k-1/revoke"));
        expect(res.status).toBe(200);
        expect(prismaMock.apiKey.update).toHaveBeenCalledWith({ where: { id: "k-1" }, data: { revokedAt: NOW } });
        expect(res.body.message).toBe("API key revoked");
    });

    it("is denied without authcore.api_keys.manage", async () => {
        granted.clear();
        const res = await asAdmin(request(buildApp()).post("/internal-admin/api-keys/k-1/revoke"));
        expect(res.status).toBe(403);
        expect(prismaMock.apiKey.update).not.toHaveBeenCalled();
    });

    it.each([
        ["get", "/internal-admin/api-keys"],
        ["post", "/internal-admin/api-keys/k-1/revoke"],
    ] as const)("%s %s forwards errors as 500", async (method, path) => {
        silenceConsoleError();
        prismaMock.apiKey.findMany.mockRejectedValue(new Error("db down"));
        prismaMock.apiKey.count.mockResolvedValue(0);
        prismaMock.apiKey.update.mockRejectedValue(new Error("db down"));
        const res = await asAdmin((request(buildApp()) as any)[method](path));
        expect(res.status).toBe(500);
    });
});

describe("Emails", () => {
    beforeEach(() => grant("authcore.email.send"));

    it("recent lists the last 100 email-sending audit events", async () => {
        prismaMock.auditLog.findMany.mockResolvedValue([{ id: "log-1" }]);
        const res = await asAdmin(request(buildApp()).get("/internal-admin/emails"));
        expect(res.status).toBe(200);
        expect(prismaMock.auditLog.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { action: { in: ["PASSWORD_RESET_REQUESTED", "MFA_SETUP"] } },
                take: 100,
            })
        );
        expect(res.body).toEqual({ logs: [{ id: "log-1" }] });
    });

    it("send rejects an empty subject with 400 and sends nothing", async () => {
        const res = await asAdmin(
            request(buildApp()).post("/internal-admin/emails/send").send({ userId: "u-1", subject: "", message: "hi" })
        );
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("validation_error");
        expect(emailService.sendManualAdminEmail).not.toHaveBeenCalled();
    });

    it("send returns 404 for an unknown recipient", async () => {
        prismaMock.user.findUnique.mockResolvedValue(null);
        const res = await asAdmin(
            request(buildApp()).post("/internal-admin/emails/send").send({ userId: "u-x", subject: "s", message: "m" })
        );
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("user_not_found");
        expect(emailService.sendManualAdminEmail).not.toHaveBeenCalled();
    });

    it("send emails the user's address and audit-logs EMAIL_SENT with only the subject in metadata", async () => {
        prismaMock.user.findUnique.mockResolvedValue({ email: "u1@example.com" });

        const res = await asAdmin(
            request(buildApp())
                .post("/internal-admin/emails/send")
                .send({ userId: "u-1", subject: "Hello", message: "Body text" })
        );

        expect(res.status).toBe(200);
        expect(emailService.sendManualAdminEmail).toHaveBeenCalledWith("u1@example.com", "Hello", "Body text");
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "EMAIL_SENT",
                targetUserId: "u-1",
                metadata: { subject: "Hello" },
            })
        );
    });

    it("recent forwards errors as 500", async () => {
        silenceConsoleError();
        prismaMock.auditLog.findMany.mockRejectedValue(new Error("db down"));
        const res = await asAdmin(request(buildApp()).get("/internal-admin/emails"));
        expect(res.status).toBe(500);
    });
});

describe("Sessions", () => {
    beforeEach(() => grant("authcore.sessions.read", "authcore.sessions.revoke"));

    it("list only returns unrevoked, unexpired sessions", async () => {
        prismaMock.userSession.findMany.mockResolvedValue([]);
        prismaMock.userSession.count.mockResolvedValue(0);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/sessions?page=2&limit=25"));

        expect(res.status).toBe(200);
        const where = { revokedAt: null, expiresAt: { gt: NOW } };
        expect(prismaMock.userSession.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where, skip: 25, take: 25 })
        );
        expect(prismaMock.userSession.count).toHaveBeenCalledWith({ where });
    });

    it("revoke revokes by the session's token and audit-logs against the session owner", async () => {
        prismaMock.userSession.findUniqueOrThrow.mockResolvedValue({ id: "s-1", sessionToken: "tok-1", userId: "u-9" });

        const res = await asAdmin(request(buildApp()).delete("/internal-admin/sessions/s-1"));

        expect(res.status).toBe(200);
        expect(sessionService.revokeSessionByToken).toHaveBeenCalledWith("tok-1");
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "SESSIONS_REVOKED",
                targetUserId: "u-9",
                targetResourceType: "SESSION",
                targetResourceId: "s-1",
            })
        );
    });

    it("revoke of an unknown session fails without revoking or auditing", async () => {
        silenceConsoleError();
        prismaMock.userSession.findUniqueOrThrow.mockRejectedValue(new Error("No record"));
        const res = await asAdmin(request(buildApp()).delete("/internal-admin/sessions/s-x"));
        expect(res.status).toBe(500);
        expect(sessionService.revokeSessionByToken).not.toHaveBeenCalled();
        expect(adminAuditService.logAdminEvent).not.toHaveBeenCalled();
    });

    it("list forwards errors as 500", async () => {
        silenceConsoleError();
        prismaMock.userSession.findMany.mockRejectedValue(new Error("db down"));
        prismaMock.userSession.count.mockResolvedValue(0);
        const res = await asAdmin(request(buildApp()).get("/internal-admin/sessions"));
        expect(res.status).toBe(500);
    });
});

describe("Signing keys", () => {
    beforeEach(() => grant("authcore.signing_keys.read", "authcore.signing_keys.rotate"));

    it("list paginates and never selects private key material", async () => {
        prismaMock.signingKey.findMany.mockResolvedValue([]);
        prismaMock.signingKey.count.mockResolvedValue(3);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/signing-keys?limit=2"));

        expect(res.status).toBe(200);
        const select = prismaMock.signingKey.findMany.mock.calls[0][0].select;
        expect(Object.keys(select).some((k) => /private/i.test(k))).toBe(false);
        expect(res.body.pagination).toEqual({ page: 1, limit: 2, total: 3, pages: 2 });
    });

    it("rotate-one rotates that client's key and audit-logs the new kid", async () => {
        (keyService.rotateKeys as any).mockResolvedValue({ kid: "kid-new" });

        const res = await asAdmin(request(buildApp()).post("/internal-admin/signing-keys/c-1/rotate"));

        expect(res.status).toBe(200);
        expect(keyService.rotateKeys).toHaveBeenCalledWith("c-1");
        expect(res.body).toEqual({ message: "Key rotated", kid: "kid-new" });
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "SIGNING_KEY_ROTATED",
                targetResourceId: "c-1",
                metadata: { kid: "kid-new" },
            })
        );
    });

    it("rotate-all rotates once per distinct client and writes one audit entry each", async () => {
        prismaMock.signingKey.findMany.mockResolvedValue([{ oauthClientId: "c-1" }, { oauthClientId: "c-2" }]);
        (keyService.rotateKeys as any).mockImplementation(async (id: string) => ({ kid: `kid-${id}` }));

        const res = await asAdmin(request(buildApp()).post("/internal-admin/signing-keys/rotate-all"));

        expect(res.status).toBe(200);
        expect(prismaMock.signingKey.findMany).toHaveBeenCalledWith({
            distinct: ["oauthClientId"],
            select: { oauthClientId: true },
        });
        expect(res.body.rotated).toEqual([
            { oauthClientId: "c-1", kid: "kid-c-1" },
            { oauthClientId: "c-2", kid: "kid-c-2" },
        ]);
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledTimes(2);
    });

    it("rotate-all is denied with only signing_keys.read", async () => {
        granted.delete("authcore.signing_keys.rotate");
        const res = await asAdmin(request(buildApp()).post("/internal-admin/signing-keys/rotate-all"));
        expect(res.status).toBe(403);
        expect(keyService.rotateKeys).not.toHaveBeenCalled();
    });

    it.each([
        ["get", "/internal-admin/signing-keys"],
        ["post", "/internal-admin/signing-keys/c-1/rotate"],
        ["post", "/internal-admin/signing-keys/rotate-all"],
    ] as const)("%s %s forwards errors as 500", async (method, path) => {
        silenceConsoleError();
        prismaMock.signingKey.findMany.mockRejectedValue(new Error("db down"));
        prismaMock.signingKey.count.mockResolvedValue(0);
        (keyService.rotateKeys as any).mockRejectedValue(new Error("rotate failed"));
        const res = await asAdmin((request(buildApp()) as any)[method](path));
        expect(res.status).toBe(500);
        expect(adminAuditService.logAdminEvent).not.toHaveBeenCalled();
    });
});

describe("Audit logs and security events", () => {
    beforeEach(() => grant("authcore.audit_logs.read", "authcore.security.read"));

    it("audit-logs paginates the platform-wide audit log", async () => {
        prismaMock.auditLog.findMany.mockResolvedValue([{ id: "l-1" }]);
        prismaMock.auditLog.count.mockResolvedValue(51);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/audit-logs?page=2"));

        expect(res.status).toBe(200);
        expect(prismaMock.auditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 50, take: 50 }));
        expect(res.body).toEqual({ logs: [{ id: "l-1" }], pagination: { page: 2, limit: 50, total: 51, pages: 2 } });
    });

    it("security-events filters to security-relevant actions only, for both rows and count", async () => {
        prismaMock.auditLog.findMany.mockResolvedValue([]);
        prismaMock.auditLog.count.mockResolvedValue(0);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/security-events?limit=10"));

        expect(res.status).toBe(200);
        const where = prismaMock.auditLog.findMany.mock.calls[0][0].where;
        expect(where.action.in).toEqual(
            expect.arrayContaining(["FAILED_LOGIN", "TOKEN_REUSE_DETECTED", "ACCOUNT_LOCKED", "MFA_FAILED"])
        );
        expect(where.action.in).not.toContain("LOGIN");
        expect(prismaMock.auditLog.count).toHaveBeenCalledWith({ where });
        expect(res.body).toEqual({ events: [], pagination: { page: 1, limit: 10, total: 0, pages: 0 } });
    });

    it("admin-audit-logs reads the separate AdminAuditLog table", async () => {
        prismaMock.adminAuditLog.findMany.mockResolvedValue([{ id: "a-1" }]);
        prismaMock.adminAuditLog.count.mockResolvedValue(1);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/admin-audit-logs"));

        expect(res.status).toBe(200);
        expect(prismaMock.auditLog.findMany).not.toHaveBeenCalled();
        expect(res.body.logs).toEqual([{ id: "a-1" }]);
    });

    it("security-events requires authcore.security.read", async () => {
        granted.delete("authcore.security.read");
        const res = await asAdmin(request(buildApp()).get("/internal-admin/security-events"));
        expect(res.status).toBe(403);
    });

    it.each(["/internal-admin/audit-logs", "/internal-admin/security-events", "/internal-admin/admin-audit-logs"])(
        "%s forwards errors as 500",
        async (path) => {
            silenceConsoleError();
            prismaMock.auditLog.findMany.mockRejectedValue(new Error("db down"));
            prismaMock.auditLog.count.mockResolvedValue(0);
            prismaMock.adminAuditLog.findMany.mockRejectedValue(new Error("db down"));
            prismaMock.adminAuditLog.count.mockResolvedValue(0);
            const res = await asAdmin(request(buildApp()).get(path));
            expect(res.status).toBe(500);
        }
    );
});

describe("Dashboard, analytics and system", () => {
    beforeEach(() => grant("authcore.analytics.read", "authcore.jobs.read", "authcore.system.read"));

    it("stats returns platform counts plus in-process metrics", async () => {
        prismaMock.user.count.mockResolvedValueOnce(10).mockResolvedValueOnce(7);
        prismaMock.application.count.mockResolvedValue(3);
        prismaMock.oAuthClient.count.mockResolvedValue(4);
        prismaMock.accessToken.count.mockResolvedValue(5);
        prismaMock.auditLog.count.mockResolvedValue(6);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/stats"));

        expect(res.status).toBe(200);
        expect(prismaMock.user.count).toHaveBeenCalledWith({ where: { isActive: true } });
        expect(res.body).toEqual({
            users: { total: 10, active: 7 },
            applications: 3,
            oauthClients: 4,
            tokens: 5,
            auditLogs: 6,
            metrics: { requests: 42 },
        });
    });

    // Run far east of UTC (UTC+14) on purpose: buckets used to start at local midnight while being
    // keyed by UTC date, which dropped today's events and shifted every day on such a server.
    it("trends buckets the last 14 days per UTC day whatever the server's timezone, ignoring rows outside the window", async () => {
        const originalTz = process.env.TZ;
        process.env.TZ = "Pacific/Kiritimati";
        try {
            const daysBack = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
            prismaMock.user.findMany.mockResolvedValue([
                { createdAt: NOW },
                { createdAt: NOW },
                { createdAt: daysBack(13) },
            ]);
            prismaMock.auditLog.findMany.mockResolvedValue([{ createdAt: daysBack(1) }, { createdAt: daysBack(40) }]);
            prismaMock.application.findMany.mockResolvedValue([]);

            const res = await asAdmin(request(buildApp()).get("/internal-admin/stats/trends"));

            expect(res.status).toBe(200);
            const since = new Date("2026-06-02T00:00:00Z");
            expect(prismaMock.user.findMany).toHaveBeenCalledWith({
                where: { createdAt: { gte: since } },
                select: { createdAt: true },
            });
            expect(prismaMock.auditLog.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: { action: "LOGIN", createdAt: { gte: since } },
                })
            );
            expect(res.body.days[0]).toBe("2026-06-02");
            expect(res.body.days[13]).toBe("2026-06-15");

            const signups = new Array(14).fill(0);
            signups[0] = 1;
            signups[13] = 2;
            const logins = new Array(14).fill(0);
            logins[12] = 1; // the 40-day-old login falls outside the window and is dropped
            expect(res.body.signups).toEqual(signups);
            expect(res.body.logins).toEqual(logins);
            expect(res.body.newApplications).toEqual(new Array(14).fill(0));
        } finally {
            if (originalTz === undefined) delete process.env.TZ;
            else process.env.TZ = originalTz;
        }
    });

    it("analytics counts the last 30 days of signups and logins plus active apps/clients", async () => {
        prismaMock.user.count.mockResolvedValue(8);
        prismaMock.auditLog.count.mockResolvedValue(20);
        prismaMock.application.count.mockResolvedValue(2);
        prismaMock.oAuthClient.count.mockResolvedValue(3);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/analytics"));

        const since30d = new Date(NOW.getTime() - 30 * 86_400_000);
        expect(prismaMock.user.count).toHaveBeenCalledWith({ where: { createdAt: { gte: since30d } } });
        expect(prismaMock.auditLog.count).toHaveBeenCalledWith({
            where: { action: "LOGIN", createdAt: { gte: since30d } },
        });
        expect(prismaMock.application.count).toHaveBeenCalledWith({ where: { isActive: true } });
        expect(prismaMock.oAuthClient.count).toHaveBeenCalledWith({ where: { enabled: true } });
        expect(res.body).toEqual({
            signupsLast30d: 8,
            loginsLast30d: 20,
            activeApplications: 2,
            activeOAuthClients: 3,
            metrics: { requests: 42 },
        });
    });

    it("jobs lists the client-retention purge job", async () => {
        const res = await asAdmin(request(buildApp()).get("/internal-admin/jobs"));
        expect(res.status).toBe(200);
        expect(res.body.jobs.map((j: any) => j.name)).toEqual(["client-retention-purge"]);
    });

    it("system-health reports both dependencies healthy when they respond", async () => {
        prismaMock.$queryRaw.mockResolvedValue([{ "?column?": 1 }]);
        redisMock.ping.mockResolvedValue("PONG");
        prismaMock.signingKey.count.mockResolvedValue(4);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/system-health"));

        expect(res.status).toBe(200);
        expect(prismaMock.signingKey.count).toHaveBeenCalledWith({ where: { isActive: true } });
        expect(res.body).toEqual({
            database: "healthy",
            redis: "healthy",
            activeSigningKeys: 4,
            checkedAt: NOW.toISOString(),
        });
    });

    it("system-health reports unreachable dependencies instead of failing the request", async () => {
        prismaMock.$queryRaw.mockRejectedValue(new Error("ECONNREFUSED"));
        redisMock.ping.mockRejectedValue(new Error("ECONNREFUSED"));
        prismaMock.signingKey.count.mockResolvedValue(0);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/system-health"));

        expect(res.status).toBe(200);
        expect(res.body.database).toBe("unreachable");
        expect(res.body.redis).toBe("unreachable");
    });

    it("settings exposes only the environment name and a note", async () => {
        const res = await asAdmin(request(buildApp()).get("/internal-admin/settings"));
        expect(res.status).toBe(200);
        expect(Object.keys(res.body).sort()).toEqual(["environment", "note"]);
        expect(res.body.environment).toBe("test");
    });

    it("settings reports development when NODE_ENV is unset", async () => {
        const original = process.env.NODE_ENV;
        delete process.env.NODE_ENV;
        try {
            const res = await asAdmin(request(buildApp()).get("/internal-admin/settings"));
            expect(res.body.environment).toBe("development");
        } finally {
            process.env.NODE_ENV = original;
        }
    });

    it("stats is denied without authcore.analytics.read", async () => {
        granted.clear();
        const res = await asAdmin(request(buildApp()).get("/internal-admin/stats"));
        expect(res.status).toBe(403);
        expect(prismaMock.user.count).not.toHaveBeenCalled();
    });

    it.each([
        "/internal-admin/stats",
        "/internal-admin/stats/trends",
        "/internal-admin/analytics",
        "/internal-admin/system-health",
    ])("%s forwards errors as 500", async (path) => {
        silenceConsoleError();
        const boom = new Error("db down");
        prismaMock.user.count.mockRejectedValue(boom);
        prismaMock.user.findMany.mockRejectedValue(boom);
        prismaMock.auditLog.findMany.mockResolvedValue([]);
        prismaMock.application.findMany.mockResolvedValue([]);
        prismaMock.auditLog.count.mockResolvedValue(0);
        prismaMock.application.count.mockResolvedValue(0);
        prismaMock.oAuthClient.count.mockResolvedValue(0);
        prismaMock.accessToken.count.mockResolvedValue(0);
        prismaMock.$queryRaw.mockResolvedValue([]);
        redisMock.ping.mockResolvedValue("PONG");
        prismaMock.signingKey.count.mockRejectedValue(boom);
        const res = await asAdmin(request(buildApp()).get(path));
        expect(res.status).toBe(500);
    });
});
