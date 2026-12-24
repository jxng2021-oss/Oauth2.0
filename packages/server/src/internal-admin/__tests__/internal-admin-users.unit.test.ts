import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";
import crypto from "crypto";

/**
 * Unit coverage for the internal-admin Users surface: internal-admin.routes.ts ->
 * users.controller.ts -> users.service.ts (real), with Prisma and every outbound service
 * (session, revocation, password reset, email, admin audit) mocked at the module boundary.
 */

const { prismaMock, granted } = vi.hoisted(() => ({
    granted: new Set<string>(),
    prismaMock: {
        user: { findMany: vi.fn(), count: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
        auditLog: { groupBy: vi.fn() },
        verificationToken: { deleteMany: vi.fn(), create: vi.fn() },
    },
}));

vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../../lib/redis.js", () => ({ redis: { ping: vi.fn() } }));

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
    sessionService: {
        getUserSessions: vi.fn(),
        revokeAllUserSessions: vi.fn(),
        revokeSessionByToken: vi.fn(),
    },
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
    metricsService: { getMetrics: vi.fn(() => ({})) },
}));

vi.mock("../../clients/client.repository.js", () => ({
    clientRepository: { findByClientId: vi.fn() },
}));

import { internalAdminRoutes } from "../internal-admin.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { adminAuditService } from "../../admin-rbac/admin-audit.service.js";
import { sessionService } from "../../session/session.service.js";
import { securityRevocationService } from "../../security/security-revocation.service.js";
import { userServices } from "../../users/user.service.js";
import { emailService } from "../../email/email.service.js";

const ADMIN_ID = "admin-1";
const USER_UUID = "3f2b8c1e-9a4d-4e2b-8f1a-0c5d6e7f8a9b";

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

// Pulls the AND clauses out of the where passed to prisma.user.findMany.
function andClauses(): any[] {
    return prismaMock.user.findMany.mock.calls[0][0].where.AND ?? [];
}

function userRow(overrides: Record<string, unknown> = {}) {
    return {
        id: "u-1",
        email: "u1@example.com",
        username: null,
        givenName: null,
        familyName: null,
        isActive: true,
        emailVerified: true,
        lockedUntil: null,
        createdAt: new Date("2026-01-01T00:00:00Z"),
        adminRoles: [],
        _count: { applications: 0, workspaces: 0 },
        ...overrides,
    };
}

const NOW = new Date("2026-06-15T12:00:00Z");
const LOCAL_MIDNIGHT = new Date(new Date(NOW).setHours(0, 0, 0, 0));

beforeEach(() => {
    vi.resetAllMocks();
    vi.restoreAllMocks();
    granted.clear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    prismaMock.user.findMany.mockResolvedValue([]);
    prismaMock.user.count.mockResolvedValue(0);
    prismaMock.auditLog.groupBy.mockResolvedValue([]);
});

afterEach(() => {
    vi.useRealTimers();
});

describe("internal-admin Users — access gating", () => {
    it("rejects an unauthenticated request with 401 before touching the database", async () => {
        const res = await request(buildApp()).get("/internal-admin/users");
        expect(res.status).toBe(401);
        expect(prismaMock.user.findMany).not.toHaveBeenCalled();
    });

    it("rejects an authenticated user who holds no internal admin role with 403", async () => {
        grant("authcore.users.read");
        const res = await request(buildApp()).get("/internal-admin/users").set("x-test-user-id", "developer-1");
        expect(res.status).toBe(403);
        expect(res.body.error).toBe("forbidden");
        expect(prismaMock.user.findMany).not.toHaveBeenCalled();
    });

    it("rejects an internal admin missing the specific route permission, naming the permission", async () => {
        grant("authcore.users.read");
        const res = await asAdmin(request(buildApp()).delete("/internal-admin/users/u-1"));
        expect(res.status).toBe(403);
        expect(res.body.message).toBe("Missing required permission: authcore.users.delete");
        expect(prismaMock.user.update).not.toHaveBeenCalled();
    });
});

describe("GET /internal-admin/users — list", () => {
    beforeEach(() => grant("authcore.users.read"));

    it("paginates from page/limit, applies no filter when none given, and reports page count", async () => {
        prismaMock.user.count.mockResolvedValue(25);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/users?page=3&limit=10"));

        expect(res.status).toBe(200);
        const args = prismaMock.user.findMany.mock.calls[0][0];
        expect(args.where).toEqual({});
        expect(args.skip).toBe(20);
        expect(args.take).toBe(10);
        expect(prismaMock.user.count).toHaveBeenCalledWith({ where: {} });
        expect(res.body.pagination).toEqual({ page: 3, limit: 10, total: 25, pages: 3 });
        // No rows -> no last-login lookup at all.
        expect(prismaMock.auditLog.groupBy).not.toHaveBeenCalled();
    });

    it("defaults to page 1 / limit 20", async () => {
        await asAdmin(request(buildApp()).get("/internal-admin/users"));
        const args = prismaMock.user.findMany.mock.calls[0][0];
        expect(args.skip).toBe(0);
        expect(args.take).toBe(20);
    });

    it("maps rows to display name, highest-precedence role, computed status and last login", async () => {
        const lastLogin = new Date("2026-06-14T08:00:00Z");
        prismaMock.user.findMany.mockResolvedValue([
            userRow({
                id: "u-locked",
                givenName: "Ada",
                familyName: "Lovelace",
                lockedUntil: new Date("2026-06-15T13:00:00Z"),
                adminRoles: [{ role: { name: "READ_ONLY_ADMIN" } }, { role: { name: "SECURITY_ADMIN" } }],
                _count: { applications: 2, workspaces: 1 },
            }),
            userRow({
                id: "u-suspended",
                username: "bob",
                isActive: false,
                lockedUntil: new Date("2026-06-01T00:00:00Z"),
            }),
            userRow({ id: "u-active", givenName: "Cy" }),
        ]);
        prismaMock.user.count.mockResolvedValue(3);
        prismaMock.auditLog.groupBy.mockResolvedValue([{ actorId: "u-locked", _max: { createdAt: lastLogin } }]);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/users"));

        expect(res.status).toBe(200);
        expect(prismaMock.auditLog.groupBy).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { action: "LOGIN", actorId: { in: ["u-locked", "u-suspended", "u-active"] } },
            })
        );

        const [locked, suspended, active] = res.body.users;
        expect(locked).toMatchObject({
            id: "u-locked",
            name: "Ada Lovelace",
            status: "locked",
            role: "SECURITY_ADMIN",
            appsCount: 2,
            workspacesCount: 1,
            lastLoginAt: lastLogin.toISOString(),
        });
        // Expired lock + inactive -> suspended; falls back to username for the name.
        expect(suspended).toMatchObject({ name: "bob", status: "suspended", role: "DEVELOPER", lastLoginAt: null });
        expect(active).toMatchObject({ name: "Cy", status: "active" });
    });

    it("falls back to the email as display name when the user has no name or username", async () => {
        prismaMock.user.findMany.mockResolvedValue([userRow()]);
        const res = await asAdmin(request(buildApp()).get("/internal-admin/users"));
        expect(res.body.users[0].name).toBe("u1@example.com");
    });

    it("search on a non-UUID string matches text columns but never the UUID id column", async () => {
        await asAdmin(request(buildApp()).get("/internal-admin/users?search=acme"));

        const or = andClauses()[0].OR;
        expect(or).toContainEqual({ email: { contains: "acme", mode: "insensitive" } });
        expect(or).toContainEqual({ workspaces: { some: { name: { contains: "acme", mode: "insensitive" } } } });
        expect(or.some((c: any) => "id" in c)).toBe(false);
    });

    it("search on a full UUID additionally matches the id column exactly", async () => {
        await asAdmin(request(buildApp()).get(`/internal-admin/users?search=${USER_UUID}`));
        expect(andClauses()[0].OR).toContainEqual({ id: { equals: USER_UUID } });
    });

    it.each([
        ["locked", [{ lockedUntil: { gt: NOW } }]],
        ["suspended", [{ isActive: false }, { OR: [{ lockedUntil: null }, { lockedUntil: { lte: NOW } }] }]],
        ["active", [{ isActive: true }, { OR: [{ lockedUntil: null }, { lockedUntil: { lte: NOW } }] }]],
        ["pending_verification", [{ emailVerified: false }]],
    ])("status=%s translates into the matching where clause", async (status, expected) => {
        await asAdmin(request(buildApp()).get(`/internal-admin/users?status=${status}`));
        expect(andClauses()).toEqual(expected);
    });

    it("role=DEVELOPER matches users holding no admin role at all", async () => {
        await asAdmin(request(buildApp()).get("/internal-admin/users?role=DEVELOPER"));
        expect(andClauses()).toEqual([{ adminRoles: { none: {} } }]);
    });

    it("role=<admin role> matches users holding that role", async () => {
        await asAdmin(request(buildApp()).get("/internal-admin/users?role=SUPPORT_ADMIN"));
        expect(andClauses()).toEqual([{ adminRoles: { some: { role: { name: "SUPPORT_ADMIN" } } } }]);
    });

    it.each([
        ["today", { gte: LOCAL_MIDNIGHT }],
        ["7d", { gte: new Date(NOW.getTime() - 7 * 86_400_000) }],
        ["month", { gte: new Date(NOW.getTime() - 30 * 86_400_000) }],
    ])("createdRange=%s filters createdAt from the right cutoff", async (range, expected) => {
        await asAdmin(request(buildApp()).get(`/internal-admin/users?createdRange=${range}`));
        expect(andClauses()).toEqual([{ createdAt: expected }]);
    });

    it("createdRange=custom uses createdFrom/createdTo as inclusive bounds", async () => {
        await asAdmin(
            request(buildApp()).get(
                "/internal-admin/users?createdRange=custom&createdFrom=2026-01-01&createdTo=2026-02-01"
            )
        );
        expect(andClauses()).toEqual([{ createdAt: { gte: new Date("2026-01-01"), lte: new Date("2026-02-01") } }]);
    });

    it("createdRange=custom with only an upper bound applies only lte", async () => {
        await asAdmin(request(buildApp()).get("/internal-admin/users?createdRange=custom&createdTo=2026-02-01"));
        expect(andClauses()).toEqual([{ createdAt: { lte: new Date("2026-02-01") } }]);
    });

    it("createdRange=custom with no bounds applies no createdAt filter", async () => {
        await asAdmin(request(buildApp()).get("/internal-admin/users?createdRange=custom"));
        expect(prismaMock.user.findMany.mock.calls[0][0].where).toEqual({});
    });

    it("lastLoginRange=inactive30 excludes users who logged in within the last 30 days", async () => {
        prismaMock.auditLog.groupBy.mockResolvedValueOnce([
            { actorId: "recent", _max: { createdAt: new Date("2026-06-10T00:00:00Z") } },
            { actorId: "old", _max: { createdAt: new Date("2026-01-01T00:00:00Z") } },
            { actorId: "never", _max: { createdAt: null } },
        ]);

        await asAdmin(request(buildApp()).get("/internal-admin/users?lastLoginRange=inactive30"));

        expect(prismaMock.auditLog.groupBy).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { action: "LOGIN", actorId: { not: null } },
            })
        );
        expect(andClauses()).toEqual([{ id: { notIn: ["recent"] } }]);
    });

    it("lastLoginRange=today keeps only users whose last login is since local midnight", async () => {
        prismaMock.auditLog.groupBy.mockResolvedValueOnce([
            { actorId: "today", _max: { createdAt: new Date(NOW.getTime() - 60_000) } },
            { actorId: "lastweek", _max: { createdAt: new Date(NOW.getTime() - 5 * 86_400_000) } },
        ]);
        await asAdmin(request(buildApp()).get("/internal-admin/users?lastLoginRange=today"));
        expect(andClauses()).toEqual([{ id: { in: ["today"] } }]);
    });

    it("lastLoginRange=week keeps users whose last login is within 7 days", async () => {
        prismaMock.auditLog.groupBy.mockResolvedValueOnce([
            { actorId: "lastweek", _max: { createdAt: new Date(NOW.getTime() - 5 * 86_400_000) } },
            { actorId: "old", _max: { createdAt: new Date(NOW.getTime() - 20 * 86_400_000) } },
        ]);
        await asAdmin(request(buildApp()).get("/internal-admin/users?lastLoginRange=week"));
        expect(andClauses()).toEqual([{ id: { in: ["lastweek"] } }]);
    });

    it("surfaces a database failure as a 500", async () => {
        prismaMock.user.findMany.mockRejectedValue(new Error("db down"));
        vi.spyOn(console, "error").mockImplementation(() => {});
        const res = await asAdmin(request(buildApp()).get("/internal-admin/users"));
        expect(res.status).toBe(500);
        expect(res.body.error).toBe("internal_server_error");
    });
});

describe("GET /internal-admin/users/:id — detail", () => {
    beforeEach(() => grant("authcore.users.read"));

    it("returns 404 user_not_found for an unknown user", async () => {
        prismaMock.user.findUnique.mockResolvedValue(null);
        const res = await asAdmin(request(buildApp()).get("/internal-admin/users/missing"));
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("user_not_found");
        expect(sessionService.getUserSessions).not.toHaveBeenCalled();
    });

    it("assembles the detail tabs and never exposes passwordHash or mfaSecret", async () => {
        prismaMock.user.findUnique.mockResolvedValue({
            id: "u-1",
            email: "u1@example.com",
            username: "u1",
            givenName: "Ada",
            familyName: "Lovelace",
            emailVerified: true,
            createdAt: new Date("2026-01-01T00:00:00Z"),
            isActive: true,
            mfaEnabled: true,
            failedLoginAttempts: 2,
            lockedUntil: null,
            passwordHash: "$2b$12$secret-hash",
            mfaSecret: "iv:tag:cipher",
            passkeys: [{ id: "pk-1" }],
            applications: [{ id: "app-1" }],
            workspaces: [{ id: "ws-1" }],
            consents: [
                {
                    applicationId: "app-9",
                    application: { id: "app-9", name: "Other App" },
                    scopes: "openid",
                    createdAt: new Date("2026-02-01T00:00:00Z"),
                },
            ],
        });
        (sessionService.getUserSessions as any).mockResolvedValue([{ id: "s-1" }]);

        const res = await asAdmin(request(buildApp()).get("/internal-admin/users/u-1"));

        expect(res.status).toBe(200);
        expect(sessionService.getUserSessions).toHaveBeenCalledWith("u-1");
        expect(res.body.overview).toMatchObject({ id: "u-1", name: "Ada Lovelace", isActive: true });
        expect(res.body.security).toEqual({
            mfaEnabled: true,
            passkeys: [{ id: "pk-1" }],
            failedLoginAttempts: 2,
            lockedUntil: null,
        });
        expect(res.body.sessions).toEqual([{ id: "s-1" }]);
        expect(res.body.applications.consents).toEqual([
            {
                applicationId: "app-9",
                applicationName: "Other App",
                scopes: "openid",
                grantedAt: "2026-02-01T00:00:00.000Z",
            },
        ]);
        expect(res.body.workspaceOwnership).toEqual([{ id: "ws-1" }]);
        expect(res.body.raw).not.toHaveProperty("passwordHash");
        expect(res.body.raw).not.toHaveProperty("mfaSecret");
        expect(JSON.stringify(res.body)).not.toContain("secret-hash");
    });

    it("reports a null name unless both given and family name are set", async () => {
        prismaMock.user.findUnique.mockResolvedValue({
            id: "u-2",
            email: "x@example.com",
            givenName: "Solo",
            familyName: null,
            passkeys: [],
            applications: [],
            workspaces: [],
            consents: [],
        });
        (sessionService.getUserSessions as any).mockResolvedValue([]);
        const res = await asAdmin(request(buildApp()).get("/internal-admin/users/u-2"));
        expect(res.body.overview.name).toBeNull();
    });
});

describe("POST /internal-admin/users/:id/suspend and /unsuspend", () => {
    beforeEach(() => grant("authcore.users.suspend"));

    it("suspend deactivates the user and runs the shared revocation cascade with trigger admin_suspend", async () => {
        prismaMock.user.update.mockResolvedValue({ id: "u-1", isActive: false });
        (securityRevocationService.revokeAllForUser as any).mockResolvedValue({
            sessionsRevoked: 1,
            refreshTokensRevoked: 2,
            accessTokensBlacklisted: 3,
        });

        const res = await asAdmin(request(buildApp()).post("/internal-admin/users/u-1/suspend"));

        expect(res.status).toBe(200);
        expect(prismaMock.user.update).toHaveBeenCalledWith({ where: { id: "u-1" }, data: { isActive: false } });
        expect(securityRevocationService.revokeAllForUser).toHaveBeenCalledWith(
            "u-1",
            "admin_suspend",
            expect.any(String),
            "admin-tests"
        );
        expect(res.body).toMatchObject({ sessionsRevoked: 1, refreshTokensRevoked: 2, accessTokensBlacklisted: 3 });
    });

    it("unsuspend reactivates the user and clears lockout state, audit-logged as USER_UNSUSPENDED", async () => {
        prismaMock.user.update.mockResolvedValue({ id: "u-1", isActive: true });

        const res = await asAdmin(request(buildApp()).post("/internal-admin/users/u-1/unsuspend"));

        expect(res.status).toBe(200);
        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: "u-1" },
            data: { isActive: true, failedLoginAttempts: 0, lockedUntil: null },
        });
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "USER_UNSUSPENDED",
                actorId: ADMIN_ID,
                targetUserId: "u-1",
                userAgent: "admin-tests",
            })
        );
        expect(res.body.message).toBe("User unsuspended");
    });

    it("does not write an audit entry when the unsuspend update fails", async () => {
        prismaMock.user.update.mockRejectedValue(new Error("Record not found"));
        vi.spyOn(console, "error").mockImplementation(() => {});
        const res = await asAdmin(request(buildApp()).post("/internal-admin/users/u-1/unsuspend"));
        expect(res.status).toBe(500);
        expect(adminAuditService.logAdminEvent).not.toHaveBeenCalled();
    });
});

describe("DELETE /internal-admin/users/:id", () => {
    beforeEach(() => grant("authcore.users.delete"));

    it("soft-deletes by deactivating and tombstoning the email with a timestamp, then audit-logs USER_DELETED", async () => {
        prismaMock.user.update.mockResolvedValue({});

        const res = await asAdmin(request(buildApp()).delete("/internal-admin/users/u-1"));

        expect(res.status).toBe(200);
        expect(prismaMock.user.update).toHaveBeenCalledWith({
            where: { id: "u-1" },
            data: { isActive: false, email: `deleted_${NOW.getTime()}_u-1` },
        });
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "USER_DELETED",
                actorId: ADMIN_ID,
                targetUserId: "u-1",
            })
        );
    });
});

describe("POST /internal-admin/users/:id/force-password-reset", () => {
    beforeEach(() => grant("authcore.users.update"));

    it("returns 404 and sends nothing when the user does not exist", async () => {
        prismaMock.user.findUnique.mockResolvedValue(null);
        const res = await asAdmin(request(buildApp()).post("/internal-admin/users/missing/force-password-reset"));
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("user_not_found");
        expect(userServices.requestPasswordReset).not.toHaveBeenCalled();
        expect(adminAuditService.logAdminEvent).not.toHaveBeenCalled();
    });

    it("triggers the standard password-reset flow for the user's email and audit-logs FORCE_PASSWORD_RESET", async () => {
        prismaMock.user.findUnique.mockResolvedValue({ email: "u1@example.com" });

        const res = await asAdmin(request(buildApp()).post("/internal-admin/users/u-1/force-password-reset"));

        expect(res.status).toBe(200);
        expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { id: "u-1" }, select: { email: true } });
        expect(userServices.requestPasswordReset).toHaveBeenCalledWith(
            "u1@example.com",
            expect.any(String),
            "admin-tests"
        );
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "FORCE_PASSWORD_RESET",
                targetUserId: "u-1",
            })
        );
    });
});

describe("POST /internal-admin/users/:id/require-email-verification", () => {
    beforeEach(() => grant("authcore.users.update"));

    it("returns 404 without touching verification state for an unknown user", async () => {
        prismaMock.user.findUnique.mockResolvedValue(null);
        const res = await asAdmin(request(buildApp()).post("/internal-admin/users/missing/require-email-verification"));
        expect(res.status).toBe(404);
        expect(prismaMock.user.update).not.toHaveBeenCalled();
        expect(prismaMock.verificationToken.create).not.toHaveBeenCalled();
    });

    it("unverifies the email, replaces unused tokens, stores only the SHA-256 hash, and emails the raw token", async () => {
        prismaMock.user.findUnique.mockResolvedValue({ id: "u-1", email: "u1@example.com" });

        const res = await asAdmin(request(buildApp()).post("/internal-admin/users/u-1/require-email-verification"));

        expect(res.status).toBe(200);
        expect(prismaMock.user.update).toHaveBeenCalledWith({ where: { id: "u-1" }, data: { emailVerified: false } });
        expect(prismaMock.verificationToken.deleteMany).toHaveBeenCalledWith({ where: { userId: "u-1", used: false } });

        const [email, rawToken] = (emailService.SendVerificationEmail as any).mock.calls[0];
        expect(email).toBe("u1@example.com");
        expect(rawToken).toMatch(/^[0-9a-f]{64}$/);

        const created = prismaMock.verificationToken.create.mock.calls[0][0].data;
        expect(created.userId).toBe("u-1");
        expect(created.token).toBe(crypto.createHash("sha256").update(rawToken).digest("hex"));
        expect(created.token).not.toBe(rawToken);
        expect(created.expiresAt).toEqual(new Date(NOW.getTime() + 60 * 60 * 1000));

        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "EMAIL_VERIFICATION_REQUIRED",
                targetUserId: "u-1",
            })
        );
    });
});

describe("POST /internal-admin/users/:id/revoke-sessions", () => {
    it("requires authcore.sessions.revoke", async () => {
        grant("authcore.users.update");
        const res = await asAdmin(request(buildApp()).post("/internal-admin/users/u-1/revoke-sessions"));
        expect(res.status).toBe(403);
        expect(sessionService.revokeAllUserSessions).not.toHaveBeenCalled();
    });

    it("revokes every session for the user and audit-logs SESSIONS_REVOKED", async () => {
        grant("authcore.sessions.revoke");
        const res = await asAdmin(request(buildApp()).post("/internal-admin/users/u-1/revoke-sessions"));
        expect(res.status).toBe(200);
        expect(sessionService.revokeAllUserSessions).toHaveBeenCalledWith("u-1");
        expect(adminAuditService.logAdminEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "SESSIONS_REVOKED",
                actorId: ADMIN_ID,
                targetUserId: "u-1",
            })
        );
    });
});
