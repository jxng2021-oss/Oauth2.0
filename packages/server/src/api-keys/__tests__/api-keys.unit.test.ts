import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";
import crypto from "crypto";

/**
 * Unit coverage for per-client API keys: api-keys.routes.ts (with the real requireClient
 * ownership middleware) -> api-keys.controller.ts -> api-keys.repository.ts against a mocked
 * Prisma client. Focus: only the hash is stored, the raw key is shown once, expiry handling,
 * derived status, and that a key can only be revoked by its owner under its own client.
 */

const { prismaMock } = vi.hoisted(() => ({
    prismaMock: {
        apiKey: { create: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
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

vi.mock("../../clients/client.repository.js", () => ({
    clientRepository: { findByClientId: vi.fn() },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logApiKeyCreated: vi.fn(), logApiKeyRevoked: vi.fn() },
}));

import { apiKeyRoutes } from "../api-keys.routes.js";
import { statusOf } from "../api-keys.controller.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { clientRepository } from "../../clients/client.repository.js";
import { auditService } from "../../audit/audit.service.js";

const OWNER = "owner-1";
const NOW = new Date("2026-06-15T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const BASE = "/clients/c-1/api-keys";

function app() {
    const a = express();
    a.use(express.json());
    a.use("/clients/:id/api-keys", apiKeyRoutes);
    a.use(errorMiddleware);
    return a;
}

const asOwner = (req: request.Test) => req.set("x-test-user-id", OWNER).set("User-Agent", "tests");

function keyRow(overrides: Record<string, unknown> = {}) {
    return {
        id: "k-1",
        name: "CI",
        description: null,
        keyPrefix: "ak_live_ab12",
        keyHash: "hash",
        lastUsedAt: null,
        expiresAt: null,
        revokedAt: null,
        createdAt: NOW,
        ownerId: OWNER,
        oauthClientId: "c-1",
        ...overrides,
    };
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    (clientRepository.findByClientId as any).mockImplementation(async (id: string) =>
        id === "c-1"
            ? { id: "c-1", application: { name: "Acme", ownerId: OWNER, workspaceId: "ws-1" } }
            : id === "c-system"
              ? { id: "c-system", application: { name: "system", ownerId: OWNER, workspaceId: "ws-1" } }
              : null
    );
    prismaMock.apiKey.create.mockImplementation(async ({ data }: any) => ({
        id: "k-new",
        lastUsedAt: null,
        revokedAt: null,
        createdAt: NOW,
        ...data,
    }));
});

afterEach(() => {
    vi.useRealTimers();
});

describe("access control (requireClient)", () => {
    it("rejects a non-owner of the client with 403 and never creates a key", async () => {
        const res = await request(app()).post(BASE).set("x-test-user-id", "attacker").send({ name: "x" });
        expect(res.status).toBe(403);
        expect(prismaMock.apiKey.create).not.toHaveBeenCalled();
    });

    it("hides the internal system client behind a 404", async () => {
        const res = await asOwner(request(app()).get("/clients/c-system/api-keys"));
        expect(res.status).toBe(404);
        expect(res.body.error).toBe("client_not_found");
    });

    it("returns 404 for an unknown client", async () => {
        const res = await asOwner(request(app()).get("/clients/c-missing/api-keys"));
        expect(res.status).toBe(404);
    });
});

describe("POST /clients/:id/api-keys", () => {
    it("requires a non-blank name", async () => {
        const res = await asOwner(request(app()).post(BASE).send({ name: "   " }));
        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: "invalid_request", message: "name is required" });
        expect(prismaMock.apiKey.create).not.toHaveBeenCalled();
    });

    it("rejects an unsupported expiresIn value", async () => {
        const res = await asOwner(request(app()).post(BASE).send({ name: "CI", expiresIn: "7d" }));
        expect(res.status).toBe(400);
        expect(res.body.message).toBe("Invalid expiresIn value");
        expect(prismaMock.apiKey.create).not.toHaveBeenCalled();
    });

    it.each(["constructor", "toString", "__proto__", "hasOwnProperty"])(
        "rejects the inherited property name %s as expiresIn with 400, not a 500",
        async (expiresIn) => {
            const res = await asOwner(request(app()).post(BASE).send({ name: "CI", expiresIn }));
            expect(res.status).toBe(400);
            expect(res.body.message).toBe("Invalid expiresIn value");
            expect(prismaMock.apiKey.create).not.toHaveBeenCalled();
        }
    );

    it("stores only the SHA-256 hash and a short prefix, and returns the raw key exactly once", async () => {
        const res = await asOwner(request(app()).post(BASE).send({ name: "  CI  ", description: "  deploys " }));

        expect(res.status).toBe(201);
        const rawKey: string = res.body.key;
        expect(rawKey).toMatch(/^ak_live_[0-9a-f]{48}$/);

        const stored = prismaMock.apiKey.create.mock.calls[0][0].data;
        expect(stored).toEqual({
            name: "CI",
            description: "deploys",
            keyPrefix: rawKey.slice(0, 12),
            keyHash: crypto.createHash("sha256").update(rawKey).digest("hex"),
            ownerId: OWNER,
            oauthClientId: "c-1",
            expiresAt: undefined,
        });
        expect(JSON.stringify(stored)).not.toContain(rawKey);
        expect(res.body).not.toHaveProperty("keyHash");
        expect(res.body.status).toBe("ACTIVE");
        expect(auditService.logApiKeyCreated).toHaveBeenCalledWith(OWNER, "k-new", "c-1", expect.any(String), "tests");
    });

    it("generates a different key every time", async () => {
        const a = await asOwner(request(app()).post(BASE).send({ name: "A" }));
        const b = await asOwner(request(app()).post(BASE).send({ name: "B" }));
        expect(a.body.key).not.toBe(b.body.key);
    });

    it.each([
        ["30d", 30],
        ["90d", 90],
        ["180d", 180],
        ["365d", 365],
    ])("expiresIn=%s sets expiresAt %i days out", async (expiresIn, days) => {
        await asOwner(request(app()).post(BASE).send({ name: "CI", expiresIn }));
        expect(prismaMock.apiKey.create.mock.calls[0][0].data.expiresAt).toEqual(new Date(NOW.getTime() + days * DAY));
    });

    it("expiresIn=never creates a non-expiring key", async () => {
        await asOwner(request(app()).post(BASE).send({ name: "CI", expiresIn: "never" }));
        expect(prismaMock.apiKey.create.mock.calls[0][0].data.expiresAt).toBeUndefined();
    });

    it("an empty description is stored as undefined", async () => {
        await asOwner(request(app()).post(BASE).send({ name: "CI", description: "   " }));
        expect(prismaMock.apiKey.create.mock.calls[0][0].data.description).toBeUndefined();
    });

    it("forwards a repository failure as 500 without auditing", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prismaMock.apiKey.create.mockRejectedValue(new Error("db down"));
        const res = await asOwner(request(app()).post(BASE).send({ name: "CI" }));
        expect(res.status).toBe(500);
        expect(auditService.logApiKeyCreated).not.toHaveBeenCalled();
    });
});

describe("GET /clients/:id/api-keys", () => {
    it("lists this client's keys newest first, serialized with derived status and no hash", async () => {
        prismaMock.apiKey.findMany.mockResolvedValue([
            keyRow({ id: "k-active" }),
            keyRow({ id: "k-revoked", revokedAt: NOW }),
            keyRow({ id: "k-expired", expiresAt: new Date(NOW.getTime() - 1) }),
        ]);

        const res = await asOwner(request(app()).get(BASE));

        expect(res.status).toBe(200);
        expect(prismaMock.apiKey.findMany).toHaveBeenCalledWith({
            where: { oauthClientId: "c-1" },
            orderBy: { createdAt: "desc" },
        });
        expect(res.body.map((k: any) => [k.id, k.status])).toEqual([
            ["k-active", "ACTIVE"],
            ["k-revoked", "REVOKED"],
            ["k-expired", "EXPIRED"],
        ]);
        for (const k of res.body) expect(k).not.toHaveProperty("keyHash");
    });

    it("forwards errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prismaMock.apiKey.findMany.mockRejectedValue(new Error("db down"));
        const res = await asOwner(request(app()).get(BASE));
        expect(res.status).toBe(500);
    });
});

describe("DELETE /clients/:id/api-keys/:apiKeyId", () => {
    it("returns 404 for an unknown key", async () => {
        prismaMock.apiKey.findUnique.mockResolvedValue(null);
        const res = await asOwner(request(app()).delete(`${BASE}/k-x`));
        expect(res.status).toBe(404);
        expect(prismaMock.apiKey.update).not.toHaveBeenCalled();
    });

    it("returns 404 (not 403) for a key owned by someone else", async () => {
        prismaMock.apiKey.findUnique.mockResolvedValue(keyRow({ ownerId: "someone-else" }));
        const res = await asOwner(request(app()).delete(`${BASE}/k-1`));
        expect(res.status).toBe(404);
        expect(prismaMock.apiKey.update).not.toHaveBeenCalled();
    });

    it("returns 404 for a key that belongs to a different client of the same owner", async () => {
        prismaMock.apiKey.findUnique.mockResolvedValue(keyRow({ oauthClientId: "c-2" }));
        const res = await asOwner(request(app()).delete(`${BASE}/k-1`));
        expect(res.status).toBe(404);
        expect(prismaMock.apiKey.update).not.toHaveBeenCalled();
    });

    it("is idempotent for an already-revoked key: no write, no duplicate audit entry", async () => {
        prismaMock.apiKey.findUnique.mockResolvedValue(keyRow({ revokedAt: new Date(NOW.getTime() - DAY) }));
        const res = await asOwner(request(app()).delete(`${BASE}/k-1`));
        expect(res.status).toBe(200);
        expect(res.body.status).toBe("REVOKED");
        expect(prismaMock.apiKey.update).not.toHaveBeenCalled();
        expect(auditService.logApiKeyRevoked).not.toHaveBeenCalled();
    });

    it("revokes the key by stamping revokedAt now and audits the revocation", async () => {
        prismaMock.apiKey.findUnique.mockResolvedValue(keyRow());
        prismaMock.apiKey.update.mockResolvedValue(keyRow({ revokedAt: NOW }));

        const res = await asOwner(request(app()).delete(`${BASE}/k-1`));

        expect(res.status).toBe(200);
        expect(prismaMock.apiKey.findUnique).toHaveBeenCalledWith({ where: { id: "k-1" } });
        expect(prismaMock.apiKey.update).toHaveBeenCalledWith({ where: { id: "k-1" }, data: { revokedAt: NOW } });
        expect(res.body.status).toBe("REVOKED");
        expect(auditService.logApiKeyRevoked).toHaveBeenCalledWith(OWNER, "k-1", "c-1", expect.any(String), "tests");
    });
});

describe("statusOf", () => {
    it("revocation takes precedence over expiry", () => {
        expect(statusOf({ revokedAt: NOW, expiresAt: new Date(NOW.getTime() - DAY) })).toBe("REVOKED");
    });

    it("a key expiring in the future is ACTIVE", () => {
        expect(statusOf({ revokedAt: null, expiresAt: new Date(NOW.getTime() + DAY) })).toBe("ACTIVE");
    });
});
