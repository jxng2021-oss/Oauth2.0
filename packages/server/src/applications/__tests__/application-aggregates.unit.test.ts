import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Unit coverage for application-aggregates.controller.ts (per-application sessions, signing
 * keys, API keys, webhooks and security stats aggregated across the app's OAuth clients),
 * through the real routes + requireApplication, real api-key/webhook repositories, and a mocked
 * Prisma client.
 */

const { prismaMock } = vi.hoisted(() => ({
    prismaMock: {
        application: { findUnique: vi.fn() },
        refreshToken: { findMany: vi.fn() },
        apiKey: { findMany: vi.fn() },
        webhookSubscription: { findMany: vi.fn() },
        userConsent: { findMany: vi.fn() },
        user: { count: vi.fn() },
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
    permissionService: { isInternalAdmin: vi.fn(async () => false) },
}));

vi.mock("../../clients/client.repository.js", () => ({
    clientRepository: { findAllByApplication: vi.fn() },
}));

vi.mock("../../keys/key.service.js", () => ({
    keyService: { listKeys: vi.fn() },
}));

vi.mock("../../audit/audit.service.js", () => ({ auditService: {} }));
vi.mock("../../webhooks/webhooks.service.js", () => ({ webhookService: {} }));
vi.mock("../../token/index.js", () => ({ tokenService: {} }));

import { applicationRoutes } from "../applications.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { clientRepository } from "../../clients/client.repository.js";
import { keyService } from "../../keys/key.service.js";

const OWNER = "owner-1";
const NOW = new Date("2026-06-15T12:00:00Z");
const CLIENTS = [
    { id: "c-web", name: "Web", platform: "web" },
    { id: "c-ios", name: "iOS", platform: "ios" },
];

function app() {
    const a = express();
    a.use(express.json());
    a.use("/applications", applicationRoutes);
    a.use(errorMiddleware);
    return a;
}

const asOwner = (req: request.Test) => req.set("x-test-user-id", OWNER);

beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    prismaMock.application.findUnique.mockResolvedValue({
        id: "app-1",
        name: "Acme",
        ownerId: OWNER,
        workspaceId: "ws-1",
    });
    (clientRepository.findAllByApplication as any).mockResolvedValue(CLIENTS);
    vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("tenant isolation", () => {
    it.each(["sessions", "signing-keys", "api-keys", "webhooks", "security-stats"])(
        "GET /applications/:id/%s is forbidden to a non-owner",
        async (path) => {
            const res = await request(app()).get(`/applications/app-1/${path}`).set("x-test-user-id", "attacker");
            expect(res.status).toBe(403);
            expect(clientRepository.findAllByApplication).not.toHaveBeenCalled();
            expect(prismaMock.userConsent.findMany).not.toHaveBeenCalled();
        }
    );
});

describe("GET /applications/:id/sessions", () => {
    it("lists live refresh-token sessions across every client, with parsed device info and client labels", async () => {
        prismaMock.refreshToken.findMany.mockResolvedValue([
            {
                id: "rt-1",
                userId: "u-1",
                oauthClientId: "c-ios",
                ipAddress: "1.2.3.4",
                userAgent:
                    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
                createdAt: NOW,
                expiresAt: NOW,
                user: { id: "u-1", email: "u1@example.com", username: null, givenName: "Ada", familyName: null },
            },
            {
                id: "rt-2",
                userId: "u-2",
                oauthClientId: "c-removed",
                ipAddress: null,
                userAgent: null,
                createdAt: NOW,
                expiresAt: NOW,
                user: { id: "u-2", email: "u2@example.com", username: "bob", givenName: null, familyName: null },
            },
        ]);

        const res = await asOwner(request(app()).get("/applications/app-1/sessions"));

        expect(res.status).toBe(200);
        expect(prismaMock.refreshToken.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { oauthClientId: { in: ["c-web", "c-ios"] }, revokedAt: null, expiresAt: { gt: NOW } },
            })
        );
        const [first, second] = res.body.sessions;
        expect(first).toMatchObject({ id: "rt-1", name: "Ada", client: { id: "c-ios", name: "iOS", platform: "ios" } });
        expect(first.device.os).toMatch(/^iOS/);
        expect(first.device.deviceType).toBe("mobile");
        expect(second).toMatchObject({
            name: "bob",
            client: null,
            device: { browser: "Unknown", os: "Unknown", deviceType: "desktop" },
        });
    });

    it("labels an unparseable user agent as Unknown/desktop", async () => {
        prismaMock.refreshToken.findMany.mockResolvedValue([
            {
                id: "rt-1",
                userId: "u-1",
                oauthClientId: "c-web",
                ipAddress: null,
                userAgent: "curl-ish",
                createdAt: NOW,
                expiresAt: NOW,
                user: { id: "u-1", email: "u1@example.com", username: null, givenName: null, familyName: null },
            },
        ]);
        const res = await asOwner(request(app()).get("/applications/app-1/sessions"));
        expect(res.body.sessions[0].name).toBe("u1@example.com");
        expect(res.body.sessions[0].device).toEqual({ browser: "Unknown", os: "Unknown", deviceType: "desktop" });
    });
});

describe("GET /applications/:id/signing-keys", () => {
    it("lists each client's keys tagged with the owning client", async () => {
        (keyService.listKeys as any).mockImplementation(async (clientId: string) => [{ kid: `kid-${clientId}` }]);

        const res = await asOwner(request(app()).get("/applications/app-1/signing-keys"));

        expect(res.status).toBe(200);
        expect(res.body.keys).toEqual([
            { kid: "kid-c-web", client: { id: "c-web", name: "Web", platform: "web" } },
            { kid: "kid-c-ios", client: { id: "c-ios", name: "iOS", platform: "ios" } },
        ]);
    });
});

describe("GET /applications/:id/api-keys", () => {
    it("serializes keys with derived status and never exposes the key hash", async () => {
        prismaMock.apiKey.findMany.mockImplementation(async ({ where }: any) =>
            where.oauthClientId === "c-web"
                ? [
                      {
                          id: "k-1",
                          name: "CI",
                          description: null,
                          keyPrefix: "ak_live_ab12",
                          keyHash: "deadbeef",
                          lastUsedAt: null,
                          expiresAt: new Date(NOW.getTime() - 1000),
                          revokedAt: null,
                          createdAt: NOW,
                          ownerId: OWNER,
                          oauthClientId: "c-web",
                      },
                  ]
                : []
        );

        const res = await asOwner(request(app()).get("/applications/app-1/api-keys"));

        expect(res.status).toBe(200);
        expect(res.body).toHaveLength(1);
        expect(res.body[0]).toMatchObject({
            id: "k-1",
            status: "EXPIRED",
            client: { id: "c-web", name: "Web", platform: "web" },
        });
        expect(res.body[0]).not.toHaveProperty("keyHash");
    });
});

describe("GET /applications/:id/webhooks", () => {
    it("lists active subscriptions per client without the signing secret or owner", async () => {
        prismaMock.webhookSubscription.findMany.mockImplementation(async ({ where }: any) =>
            where.oauthClientId === "c-ios"
                ? [
                      {
                          id: "wh-1",
                          name: "Deploy",
                          url: "https://hook",
                          events: ["user.created"],
                          secret: "iv:tag:ct",
                          ownerId: OWNER,
                          oauthClientId: "c-ios",
                          isActive: true,
                      },
                  ]
                : []
        );

        const res = await asOwner(request(app()).get("/applications/app-1/webhooks"));

        expect(res.status).toBe(200);
        expect(prismaMock.webhookSubscription.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { oauthClientId: "c-web", isActive: true } })
        );
        expect(res.body).toEqual([
            {
                id: "wh-1",
                name: "Deploy",
                url: "https://hook",
                events: ["user.created"],
                oauthClientId: "c-ios",
                client: { id: "c-ios", name: "iOS", platform: "ios" },
            },
        ]);
    });
});

describe("GET /applications/:id/security-stats", () => {
    it("reports zeroes without querying passkeys when nobody has consented", async () => {
        prismaMock.userConsent.findMany.mockResolvedValue([]);
        const res = await asOwner(request(app()).get("/applications/app-1/security-stats"));
        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            totalUsers: 0,
            mfaEnrolledCount: 0,
            mfaEnrolledPct: 0,
            passkeyEnrolledCount: 0,
            passkeyEnrolledPct: 0,
        });
        expect(prismaMock.user.count).not.toHaveBeenCalled();
    });

    it("computes rounded MFA and passkey adoption over the app's consented users", async () => {
        prismaMock.userConsent.findMany.mockResolvedValue([
            { userId: "u-1", user: { mfaEnabled: true } },
            { userId: "u-2", user: { mfaEnabled: false } },
            { userId: "u-3", user: { mfaEnabled: true } },
        ]);
        prismaMock.user.count.mockResolvedValue(1);

        const res = await asOwner(request(app()).get("/applications/app-1/security-stats"));

        expect(prismaMock.userConsent.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { applicationId: "app-1" } })
        );
        expect(prismaMock.user.count).toHaveBeenCalledWith({
            where: { id: { in: ["u-1", "u-2", "u-3"] }, passkeys: { some: {} } },
        });
        expect(res.body).toEqual({
            totalUsers: 3,
            mfaEnrolledCount: 2,
            mfaEnrolledPct: 67,
            passkeyEnrolledCount: 1,
            passkeyEnrolledPct: 33,
        });
    });
});

describe("error handling", () => {
    it.each(["sessions", "signing-keys", "api-keys", "webhooks"])(
        "GET /applications/:id/%s forwards errors as 500",
        async (path) => {
            vi.spyOn(console, "error").mockImplementation(() => {});
            (clientRepository.findAllByApplication as any).mockRejectedValue(new Error("db down"));
            const res = await asOwner(request(app()).get(`/applications/app-1/${path}`));
            expect(res.status).toBe(500);
        }
    );

    it("security-stats forwards errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prismaMock.userConsent.findMany.mockRejectedValue(new Error("db down"));
        const res = await asOwner(request(app()).get("/applications/app-1/security-stats"));
        expect(res.status).toBe(500);
    });
});
