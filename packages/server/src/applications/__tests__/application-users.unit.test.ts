import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Unit coverage for application-users.controller.ts (an application's end users: list,
 * detail, suspend/unsuspend/remove consent, role assignment) through the real routes and the
 * real requireApplication middleware, with Prisma and the identity/token/audit/webhook
 * services mocked.
 */

const { prismaMock } = vi.hoisted(() => ({
    prismaMock: {
        application: { findUnique: vi.fn() },
        userConsent: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
        passkeyCredential: { findMany: vi.fn(), count: vi.fn() },
        auditLog: { findMany: vi.fn() },
        applicationUserRole: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
        applicationGroupMember: { findMany: vi.fn() },
    },
}));

vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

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
    permissionService: { isInternalAdmin: vi.fn(async () => false) },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: { revokeAllUserTokensForApplication: vi.fn() },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logConsentSuspended: vi.fn(),
        logConsentUnsuspended: vi.fn(),
        logConsentDeleted: vi.fn(),
        logIdentityEvent: vi.fn(),
    },
}));

vi.mock("../../webhooks/webhooks.service.js", () => ({
    webhookService: { deliverEventForApplication: vi.fn() },
}));

vi.mock("../../identity/role.repository.js", () => ({
    roleRepository: { findById: vi.fn() },
}));

vi.mock("../../identity/group.repository.js", () => ({
    groupRepository: { findGroupsForUser: vi.fn() },
}));

vi.mock("../../identity/identity-resolution.service.js", () => ({
    identityResolutionService: { getEffectiveAccess: vi.fn() },
}));

import { applicationUsersRoutes } from "../application-users.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { tokenService } from "../../token/index.js";
import { auditService } from "../../audit/audit.service.js";
import { webhookService } from "../../webhooks/webhooks.service.js";
import { roleRepository } from "../../identity/role.repository.js";
import { groupRepository } from "../../identity/group.repository.js";
import { identityResolutionService } from "../../identity/identity-resolution.service.js";

const OWNER = "owner-1";
const BASE = "/applications/app-1/users";

function app() {
    const a = express();
    a.use(express.json());
    a.use("/applications/:id/users", applicationUsersRoutes);
    a.use(errorMiddleware);
    return a;
}

const asOwner = (req: request.Test) => req.set("x-test-user-id", OWNER).set("User-Agent", "tests");

let currentApp: Record<string, unknown> | null;

function application(overrides: Record<string, unknown> = {}) {
    return {
        id: "app-1",
        name: "Acme",
        ownerId: OWNER,
        workspaceId: "ws-1",
        signInMethods: "email username google github",
        mfaEnabled: true,
        passkeysEnabled: true,
        ...overrides,
    };
}

function consentUser(overrides: Record<string, unknown> = {}) {
    return {
        id: "u-1",
        email: "u1@example.com",
        username: null,
        givenName: null,
        familyName: null,
        picture: null,
        googleId: null,
        githubId: null,
        mfaEnabled: false,
        ...overrides,
    };
}

beforeEach(() => {
    vi.resetAllMocks();
    currentApp = application();
    prismaMock.application.findUnique.mockImplementation(async (args: any) =>
        currentApp && args.where.id === currentApp.id ? currentApp : null
    );
    prismaMock.userConsent.findMany.mockResolvedValue([]);
    vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("tenant isolation", () => {
    it("a non-owner cannot list another developer's application users", async () => {
        const res = await request(app()).get(BASE).set("x-test-user-id", "attacker");
        expect(res.status).toBe(403);
        expect(prismaMock.userConsent.findMany).not.toHaveBeenCalled();
    });

    it("a non-owner cannot suspend a user of another developer's application", async () => {
        const res = await request(app()).post(`${BASE}/u-1/suspend`).set("x-test-user-id", "attacker");
        expect(res.status).toBe(403);
        expect(prismaMock.userConsent.update).not.toHaveBeenCalled();
        expect(tokenService.revokeAllUserTokensForApplication).not.toHaveBeenCalled();
    });
});

describe("GET /applications/:id/users", () => {
    it("returns 404 if the application disappears between the access check and the query", async () => {
        prismaMock.application.findUnique.mockResolvedValueOnce(application()).mockResolvedValueOnce(null);
        const res = await asOwner(request(app()).get(BASE));
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("application_not_found");
    });

    it("with no consents, skips the per-user lookups and reports the app's MFA/passkey config", async () => {
        const res = await asOwner(request(app()).get(BASE));
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ appConfig: { mfaEnabled: true, passkeySupported: true }, users: [] });
        expect(prismaMock.passkeyCredential.findMany).not.toHaveBeenCalled();
        expect(prismaMock.auditLog.findMany).not.toHaveBeenCalled();
        expect(prismaMock.applicationUserRole.findMany).not.toHaveBeenCalled();
    });

    it("builds each row: display name, status, providers, MFA/passkey, effective roles and last sign-in", async () => {
        const created = new Date("2026-01-01T00:00:00Z");
        prismaMock.userConsent.findMany.mockResolvedValue([
            {
                id: "con-1",
                userId: "u-1",
                isActive: true,
                createdAt: created,
                scopes: "openid",
                expiresAt: null,
                user: consentUser({
                    givenName: "Ada",
                    familyName: "Lovelace",
                    username: "ada",
                    googleId: "g-1",
                    mfaEnabled: true,
                }),
            },
            {
                id: "con-2",
                userId: "u-2",
                isActive: false,
                createdAt: created,
                scopes: "openid",
                expiresAt: null,
                user: consentUser({ id: "u-2", email: "u2@example.com", githubId: "gh-2" }),
            },
        ]);
        prismaMock.passkeyCredential.findMany.mockResolvedValue([{ userId: "u-2" }]);
        const lastSignIn = new Date("2026-06-10T00:00:00Z");
        prismaMock.auditLog.findMany.mockResolvedValue([
            { actorId: "u-1", createdAt: lastSignIn },
            { actorId: "u-1", createdAt: new Date("2026-05-01T00:00:00Z") },
            { actorId: null, createdAt: lastSignIn },
        ]);
        prismaMock.applicationUserRole.findMany.mockResolvedValue([{ userId: "u-1", role: { name: "editor" } }]);
        prismaMock.applicationGroupMember.findMany.mockResolvedValue([
            { userId: "u-1", group: { roles: [{ role: { name: "admin" } }, { role: { name: "editor" } }] } },
        ]);

        const res = await asOwner(request(app()).get(BASE));

        expect(res.status).toBe(200);
        expect(prismaMock.userConsent.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { applicationId: "app-1" } })
        );
        expect(prismaMock.auditLog.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    oauthClient: { applicationId: "app-1" },
                    action: "TOKEN_ISSUED",
                    actorId: { in: ["u-1", "u-2"] },
                },
            })
        );
        expect(prismaMock.applicationGroupMember.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { userId: { in: ["u-1", "u-2"] }, group: { applicationId: "app-1" } },
            })
        );

        const [ada, second] = res.body.users;
        expect(ada).toMatchObject({
            consentId: "con-1",
            userId: "u-1",
            name: "Ada Lovelace",
            status: "active",
            providers: ["email", "username", "google"],
            mfaEnabled: true,
            passkeyEnabled: false,
            roles: ["admin", "editor"],
            lastSignInAt: lastSignIn.toISOString(),
        });
        expect(second).toMatchObject({
            name: "u2@example.com",
            status: "suspended",
            providers: ["email", "github"],
            mfaEnabled: false,
            passkeyEnabled: true,
            roles: [],
            lastSignInAt: null,
        });
    });

    it("reports MFA/passkey as null (not applicable) when the application has them disabled", async () => {
        currentApp = application({ mfaEnabled: false, passkeysEnabled: false, signInMethods: "google" });
        prismaMock.userConsent.findMany.mockResolvedValue([
            {
                id: "con-1",
                userId: "u-1",
                isActive: true,
                createdAt: new Date(),
                scopes: "",
                expiresAt: null,
                user: consentUser({ username: "solo", mfaEnabled: true }),
            },
        ]);
        prismaMock.passkeyCredential.findMany.mockResolvedValue([{ userId: "u-1" }]);
        prismaMock.auditLog.findMany.mockResolvedValue([]);
        prismaMock.applicationUserRole.findMany.mockResolvedValue([]);
        prismaMock.applicationGroupMember.findMany.mockResolvedValue([]);

        const res = await asOwner(request(app()).get(BASE));

        expect(res.body.users[0]).toMatchObject({
            name: "solo",
            mfaEnabled: null,
            passkeyEnabled: null,
            providers: [],
        });
    });

    it("forwards errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prismaMock.userConsent.findMany.mockRejectedValue(new Error("db down"));
        const res = await asOwner(request(app()).get(BASE));
        expect(res.status).toBe(500);
    });
});

describe("POST /applications/:id/users/:userId/suspend", () => {
    it("returns 404 when there is no active consent", async () => {
        prismaMock.userConsent.findUnique.mockResolvedValue({ id: "con-1", isActive: false });
        const res = await asOwner(request(app()).post(`${BASE}/u-1/suspend`));
        expect(res.status).toBe(404);
        expect(prismaMock.userConsent.update).not.toHaveBeenCalled();
    });

    it("deactivates the consent for this application only, revokes the user's tokens for it, audits and emits", async () => {
        prismaMock.userConsent.findUnique.mockResolvedValue({ id: "con-1", isActive: true });

        const res = await asOwner(request(app()).post(`${BASE}/u-1/suspend`));

        expect(res.status).toBe(200);
        expect(prismaMock.userConsent.findUnique).toHaveBeenCalledWith({
            where: { userId_applicationId: { userId: "u-1", applicationId: "app-1" } },
        });
        expect(prismaMock.userConsent.update).toHaveBeenCalledWith({
            where: { id: "con-1" },
            data: { isActive: false },
        });
        expect(tokenService.revokeAllUserTokensForApplication).toHaveBeenCalledWith("u-1", "app-1");
        expect(auditService.logConsentSuspended).toHaveBeenCalledWith(
            OWNER,
            "u-1",
            "app-1",
            expect.any(String),
            "tests"
        );
        expect(webhookService.deliverEventForApplication).toHaveBeenCalledWith("consent.suspended", "app-1", {
            applicationId: "app-1",
            userId: "u-1",
        });
    });
});

describe("POST /applications/:id/users/:userId/unsuspend", () => {
    it("returns 404 when the consent is missing", async () => {
        prismaMock.userConsent.findUnique.mockResolvedValue(null);
        const res = await asOwner(request(app()).post(`${BASE}/u-1/unsuspend`));
        expect(res.status).toBe(404);
    });

    it("returns 404 when the consent is already active", async () => {
        prismaMock.userConsent.findUnique.mockResolvedValue({ id: "con-1", isActive: true });
        const res = await asOwner(request(app()).post(`${BASE}/u-1/unsuspend`));
        expect(res.status).toBe(404);
        expect(prismaMock.userConsent.update).not.toHaveBeenCalled();
    });

    it("reactivates the consent without reissuing tokens, audits and emits", async () => {
        prismaMock.userConsent.findUnique.mockResolvedValue({ id: "con-1", isActive: false });

        const res = await asOwner(request(app()).post(`${BASE}/u-1/unsuspend`));

        expect(res.status).toBe(200);
        expect(prismaMock.userConsent.update).toHaveBeenCalledWith({
            where: { id: "con-1" },
            data: { isActive: true },
        });
        expect(tokenService.revokeAllUserTokensForApplication).not.toHaveBeenCalled();
        expect(auditService.logConsentUnsuspended).toHaveBeenCalledWith(
            OWNER,
            "u-1",
            "app-1",
            expect.any(String),
            "tests"
        );
        expect(webhookService.deliverEventForApplication).toHaveBeenCalledWith("consent.unsuspended", "app-1", {
            applicationId: "app-1",
            userId: "u-1",
        });
    });
});

describe("DELETE /applications/:id/users/:userId", () => {
    it("returns 404 when there is no consent", async () => {
        prismaMock.userConsent.findUnique.mockResolvedValue(null);
        const res = await asOwner(request(app()).delete(`${BASE}/u-1`));
        expect(res.status).toBe(404);
        expect(tokenService.revokeAllUserTokensForApplication).not.toHaveBeenCalled();
    });

    it("revokes tokens before deleting the consent, audits and emits consent.deleted", async () => {
        prismaMock.userConsent.findUnique.mockResolvedValue({ id: "con-1", isActive: true });

        const res = await asOwner(request(app()).delete(`${BASE}/u-1`));

        expect(res.status).toBe(200);
        const revokeOrder = (tokenService.revokeAllUserTokensForApplication as any).mock.invocationCallOrder[0];
        const deleteOrder = prismaMock.userConsent.delete.mock.invocationCallOrder[0];
        expect(revokeOrder).toBeLessThan(deleteOrder);
        expect(prismaMock.userConsent.delete).toHaveBeenCalledWith({ where: { id: "con-1" } });
        expect(auditService.logConsentDeleted).toHaveBeenCalledWith(OWNER, "u-1", "app-1", expect.any(String), "tests");
        expect(webhookService.deliverEventForApplication).toHaveBeenCalledWith("consent.deleted", "app-1", {
            applicationId: "app-1",
            userId: "u-1",
        });
    });

    it("forwards errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prismaMock.userConsent.findUnique.mockRejectedValue(new Error("db down"));
        const res = await asOwner(request(app()).delete(`${BASE}/u-1`));
        expect(res.status).toBe(500);
    });
});

describe("GET /applications/:id/users/:userId", () => {
    it("returns 404 if the application disappears between the access check and the query", async () => {
        prismaMock.application.findUnique.mockResolvedValueOnce(application()).mockResolvedValueOnce(null);
        const res = await asOwner(request(app()).get(`${BASE}/u-1`));
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("application_not_found");
    });

    it("returns 404 when the user never consented to this application", async () => {
        prismaMock.userConsent.findUnique.mockResolvedValue(null);
        const res = await asOwner(request(app()).get(`${BASE}/u-1`));
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("not_found");
    });

    it("returns profile, direct roles, groups and effective access for the user within this application", async () => {
        prismaMock.userConsent.findUnique.mockResolvedValue({
            id: "con-1",
            userId: "u-1",
            isActive: false,
            createdAt: new Date("2026-01-01T00:00:00Z"),
            scopes: "openid",
            expiresAt: null,
            user: consentUser({ givenName: "Ada", githubId: "gh-1", mfaEnabled: true }),
        });
        prismaMock.passkeyCredential.count.mockResolvedValue(1);
        prismaMock.applicationUserRole.findMany.mockResolvedValue([{ role: { id: "r-1", name: "editor" } }]);
        (groupRepository.findGroupsForUser as any).mockResolvedValue([{ id: "g-1" }]);
        (identityResolutionService.getEffectiveAccess as any).mockResolvedValue({
            roles: [],
            permissions: ["docs:read"],
        });

        const res = await asOwner(request(app()).get(`${BASE}/u-1`));

        expect(res.status).toBe(200);
        expect(prismaMock.applicationUserRole.findMany).toHaveBeenCalledWith({
            where: { applicationId: "app-1", userId: "u-1" },
            include: { role: true },
        });
        expect(groupRepository.findGroupsForUser).toHaveBeenCalledWith("app-1", "u-1");
        expect(identityResolutionService.getEffectiveAccess).toHaveBeenCalledWith("app-1", "u-1");
        expect(res.body.user).toMatchObject({
            consentId: "con-1",
            name: "Ada",
            status: "suspended",
            providers: ["email", "github"],
            mfaEnabled: true,
            passkeyEnabled: true,
        });
        expect(res.body.directRoles).toEqual([{ id: "r-1", name: "editor" }]);
        expect(res.body.groups).toEqual([{ id: "g-1" }]);
        expect(res.body.effectiveAccess).toEqual({ roles: [], permissions: ["docs:read"] });
    });

    it("reports MFA/passkey as null when the application has them disabled", async () => {
        currentApp = application({ mfaEnabled: false, passkeysEnabled: false });
        prismaMock.userConsent.findUnique.mockResolvedValue({
            id: "con-1",
            userId: "u-1",
            isActive: true,
            createdAt: new Date(),
            scopes: "",
            expiresAt: null,
            user: consentUser({ username: "solo" }),
        });
        prismaMock.passkeyCredential.count.mockResolvedValue(0);
        prismaMock.applicationUserRole.findMany.mockResolvedValue([]);
        (groupRepository.findGroupsForUser as any).mockResolvedValue([]);
        (identityResolutionService.getEffectiveAccess as any).mockResolvedValue({});

        const res = await asOwner(request(app()).get(`${BASE}/u-1`));

        expect(res.body.user).toMatchObject({ name: "solo", status: "active", mfaEnabled: null, passkeyEnabled: null });
    });
});

describe("POST /applications/:id/users/:userId/roles/:roleId", () => {
    it("returns 404 when the user has no consent for this application", async () => {
        prismaMock.userConsent.findUnique.mockResolvedValue(null);
        const res = await asOwner(request(app()).post(`${BASE}/u-1/roles/r-1`));
        expect(res.status).toBe(404);
        expect(prismaMock.applicationUserRole.create).not.toHaveBeenCalled();
    });

    it("refuses to assign a role that belongs to a different application", async () => {
        prismaMock.userConsent.findUnique.mockResolvedValue({ id: "con-1" });
        (roleRepository.findById as any).mockResolvedValue({ id: "r-1", applicationId: "other-app" });

        const res = await asOwner(request(app()).post(`${BASE}/u-1/roles/r-1`));

        expect(res.status).toBe(404);
        expect(res.body.error).toBe("role_not_found");
        expect(prismaMock.applicationUserRole.create).not.toHaveBeenCalled();
    });

    it("returns 404 for a role that does not exist", async () => {
        prismaMock.userConsent.findUnique.mockResolvedValue({ id: "con-1" });
        (roleRepository.findById as any).mockResolvedValue(null);
        const res = await asOwner(request(app()).post(`${BASE}/u-1/roles/r-x`));
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("role_not_found");
    });

    it("returns 409 when the role is already assigned", async () => {
        prismaMock.userConsent.findUnique.mockResolvedValue({ id: "con-1" });
        (roleRepository.findById as any).mockResolvedValue({ id: "r-1", applicationId: "app-1" });
        prismaMock.applicationUserRole.findUnique.mockResolvedValue({ id: "aur-1" });

        const res = await asOwner(request(app()).post(`${BASE}/u-1/roles/r-1`));

        expect(res.status).toBe(409);
        expect(res.body.error).toBe("role_already_assigned");
        expect(prismaMock.applicationUserRole.create).not.toHaveBeenCalled();
    });

    it("assigns the role, records the assigner, and audits USER_ROLE_ASSIGNED", async () => {
        prismaMock.userConsent.findUnique.mockResolvedValue({ id: "con-1" });
        (roleRepository.findById as any).mockResolvedValue({ id: "r-1", applicationId: "app-1" });
        prismaMock.applicationUserRole.findUnique.mockResolvedValue(null);

        const res = await asOwner(request(app()).post(`${BASE}/u-1/roles/r-1`));

        expect(res.status).toBe(201);
        expect(prismaMock.applicationUserRole.create).toHaveBeenCalledWith({
            data: { applicationId: "app-1", userId: "u-1", roleId: "r-1", assignedBy: OWNER },
        });
        expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
            OWNER,
            "USER_ROLE_ASSIGNED",
            "app-1",
            "ROLE",
            "r-1",
            { userId: "u-1" },
            expect.any(String),
            "tests"
        );
    });
});

describe("DELETE /applications/:id/users/:userId/roles/:roleId", () => {
    it("removes the assignment scoped to this application and audits USER_ROLE_REMOVED", async () => {
        const res = await asOwner(request(app()).delete(`${BASE}/u-1/roles/r-1`));

        expect(res.status).toBe(200);
        expect(prismaMock.applicationUserRole.deleteMany).toHaveBeenCalledWith({
            where: { applicationId: "app-1", userId: "u-1", roleId: "r-1" },
        });
        expect(auditService.logIdentityEvent).toHaveBeenCalledWith(
            OWNER,
            "USER_ROLE_REMOVED",
            "app-1",
            "ROLE",
            "r-1",
            { userId: "u-1" },
            expect.any(String),
            "tests"
        );
    });

    it.each([
        ["post", `${BASE}/u-1/suspend`],
        ["post", `${BASE}/u-1/unsuspend`],
        ["get", `${BASE}/u-1`],
        ["post", `${BASE}/u-1/roles/r-1`],
        ["delete", `${BASE}/u-1/roles/r-1`],
    ] as const)("%s %s forwards errors as 500", async (method, path) => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prismaMock.userConsent.findUnique.mockRejectedValue(new Error("db down"));
        prismaMock.applicationUserRole.deleteMany.mockRejectedValue(new Error("db down"));
        const res = await asOwner((request(app()) as any)[method](path));
        expect(res.status).toBe(500);
    });
});
