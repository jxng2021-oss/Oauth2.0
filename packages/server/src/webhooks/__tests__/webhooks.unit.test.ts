import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";
import crypto from "crypto";

/**
 * Unit coverage for webhooks: routes (with the real requireClient ownership middleware) ->
 * controller -> repository against a mocked Prisma client, plus webhookService delivery
 * (fan-out, HMAC signing, retry/backoff, delivery recording) and signature verification.
 * Real AES-GCM encryption for stored secrets; fetch is stubbed.
 */

const { prismaMock } = vi.hoisted(() => ({
    prismaMock: {
        webhookSubscription: { create: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
        oAuthClient: { findMany: vi.fn() },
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
    auditService: { logWebhookCreated: vi.fn(), logWebhookUpdated: vi.fn(), logWebhookDeleted: vi.fn() },
}));

import { webhookRoutes } from "../webhooks.routes.js";
import { webhookService, packWebhookSecret, unpackWebhookSecret } from "../webhooks.service.js";
import { webhookRepository } from "../webhooks.repository.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { clientRepository } from "../../clients/client.repository.js";
import { auditService } from "../../audit/audit.service.js";

const OWNER = "owner-1";
const BASE = "/clients/c-1/webhooks";
const NOW = new Date("2026-06-15T12:00:00Z");

function app() {
    const a = express();
    a.use(express.json());
    a.use("/clients/:id/webhooks", webhookRoutes);
    a.use(errorMiddleware);
    return a;
}

const asOwner = (req: request.Test) => req.set("x-test-user-id", OWNER).set("User-Agent", "tests");

function sub(overrides: Record<string, unknown> = {}) {
    return {
        id: "wh-1",
        name: "Deploy",
        description: null,
        url: "https://hooks.example/in",
        events: ["user.created"],
        secret: "iv:tag:ct",
        ownerId: OWNER,
        oauthClientId: "c-1",
        isActive: true,
        createdAt: NOW,
        ...overrides,
    };
}

const originalFetch = global.fetch;

beforeEach(() => {
    vi.resetAllMocks();
    (clientRepository.findByClientId as any).mockImplementation(async (id: string) =>
        id === "c-1" ? { id: "c-1", application: { name: "Acme", ownerId: OWNER, workspaceId: "ws-1" } } : null
    );
    prismaMock.webhookSubscription.create.mockImplementation(async ({ data }: any) => ({
        id: "wh-new",
        createdAt: NOW,
        ...data,
    }));
});

afterEach(() => {
    global.fetch = originalFetch;
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("access control", () => {
    it("rejects a non-owner of the client and never creates a subscription", async () => {
        const res = await request(app())
            .post(BASE)
            .set("x-test-user-id", "attacker")
            .send({ name: "x", url: "https://attacker.example", events: ["user.created"] });
        expect(res.status).toBe(403);
        expect(prismaMock.webhookSubscription.create).not.toHaveBeenCalled();
    });
});

describe("POST /clients/:id/webhooks", () => {
    it.each([
        [{ url: "https://h", events: ["user.created"] }],
        [{ name: "x", events: ["user.created"] }],
        [{ name: "x", url: "https://h" }],
        [{ name: "x", url: "https://h", events: [] }],
        [{ name: "x", url: "https://h", events: "user.created" }],
    ])("rejects an incomplete body %j with 400", async (body) => {
        const res = await asOwner(request(app()).post(BASE).send(body));
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("invalid_request");
        expect(prismaMock.webhookSubscription.create).not.toHaveBeenCalled();
    });

    it("rejects unknown event types", async () => {
        const res = await asOwner(
            request(app())
                .post(BASE)
                .send({ name: "x", url: "https://h", events: ["user.created", "billing.charged"] })
        );
        expect(res.status).toBe(400);
        expect(res.body.message).toBe("One or more event types are invalid");
    });

    it("persists only the encrypted secret, returns the raw secret once, and audits the creation", async () => {
        const res = await asOwner(
            request(app())
                .post(BASE)
                .send({
                    name: "Deploy",
                    description: "CD",
                    url: "https://hooks.example/in",
                    events: ["user.created", "token.issued"],
                })
        );

        expect(res.status).toBe(201);
        const rawSecret: string = res.body.secret;
        expect(rawSecret).toMatch(/^[0-9a-f]{64}$/);

        const stored = prismaMock.webhookSubscription.create.mock.calls[0][0].data;
        expect(stored).toMatchObject({
            name: "Deploy",
            description: "CD",
            url: "https://hooks.example/in",
            events: ["user.created", "token.issued"],
            ownerId: OWNER,
            oauthClientId: "c-1",
            isActive: true,
        });
        expect(stored.secret).not.toBe(rawSecret);
        expect(unpackWebhookSecret(stored.secret)).toBe(rawSecret);
        expect(auditService.logWebhookCreated).toHaveBeenCalledWith(
            OWNER,
            "wh-new",
            "c-1",
            expect.any(String),
            "tests"
        );
    });

    it("forwards a repository failure as 500 without auditing", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prismaMock.webhookSubscription.create.mockRejectedValue(new Error("db down"));
        const res = await asOwner(
            request(app())
                .post(BASE)
                .send({ name: "x", url: "https://h", events: ["user.created"] })
        );
        expect(res.status).toBe(500);
        expect(auditService.logWebhookCreated).not.toHaveBeenCalled();
    });
});

describe("GET /clients/:id/webhooks", () => {
    it("lists this client's active subscriptions without secret, owner, client id or isActive", async () => {
        prismaMock.webhookSubscription.findMany.mockResolvedValue([sub()]);

        const res = await asOwner(request(app()).get(BASE));

        expect(res.status).toBe(200);
        expect(prismaMock.webhookSubscription.findMany).toHaveBeenCalledWith({
            where: { oauthClientId: "c-1", isActive: true },
            orderBy: { createdAt: "desc" },
        });
        expect(res.body).toEqual([
            {
                id: "wh-1",
                name: "Deploy",
                description: null,
                url: "https://hooks.example/in",
                events: ["user.created"],
                createdAt: NOW.toISOString(),
            },
        ]);
    });

    it("forwards errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prismaMock.webhookSubscription.findMany.mockRejectedValue(new Error("db down"));
        const res = await asOwner(request(app()).get(BASE));
        expect(res.status).toBe(500);
    });
});

describe("PUT /clients/:id/webhooks/:webhookId", () => {
    it.each([
        ["missing", null],
        ["owned by someone else", sub({ ownerId: "someone-else" })],
        ["under a different client", sub({ oauthClientId: "c-2" })],
    ])("returns 404 for a webhook %s", async (_label, existing) => {
        prismaMock.webhookSubscription.findUnique.mockResolvedValue(existing);
        const res = await asOwner(request(app()).put(`${BASE}/wh-1`).send({ name: "x" }));
        expect(res.status).toBe(404);
        expect(prismaMock.webhookSubscription.update).not.toHaveBeenCalled();
    });

    it("rejects a non-array events value", async () => {
        prismaMock.webhookSubscription.findUnique.mockResolvedValue(sub());
        const res = await asOwner(request(app()).put(`${BASE}/wh-1`).send({ events: "user.created" }));
        expect(res.status).toBe(400);
        expect(prismaMock.webhookSubscription.update).not.toHaveBeenCalled();
    });

    it("rejects unknown event types", async () => {
        prismaMock.webhookSubscription.findUnique.mockResolvedValue(sub());
        const res = await asOwner(
            request(app())
                .put(`${BASE}/wh-1`)
                .send({ events: ["nope"] })
        );
        expect(res.status).toBe(400);
    });

    it("updates only name/description/url/events, never returns the secret, and audits", async () => {
        prismaMock.webhookSubscription.findUnique.mockResolvedValue(sub());
        prismaMock.webhookSubscription.update.mockResolvedValue(sub({ name: "Renamed" }));

        const res = await asOwner(
            request(app())
                .put(`${BASE}/wh-1`)
                .send({ name: "Renamed", ownerId: "attacker", secret: "chosen", isActive: false })
        );

        expect(res.status).toBe(200);
        expect(prismaMock.webhookSubscription.update).toHaveBeenCalledWith({
            where: { id: "wh-1" },
            data: { name: "Renamed", description: undefined, url: undefined, events: undefined },
        });
        expect(res.body).not.toHaveProperty("secret");
        expect(res.body.name).toBe("Renamed");
        expect(auditService.logWebhookUpdated).toHaveBeenCalledWith(OWNER, "wh-1", "c-1", expect.any(String), "tests");
    });
});

describe("DELETE /clients/:id/webhooks/:webhookId", () => {
    it("returns 404 for a webhook owned by someone else", async () => {
        prismaMock.webhookSubscription.findUnique.mockResolvedValue(sub({ ownerId: "someone-else" }));
        const res = await asOwner(request(app()).delete(`${BASE}/wh-1`));
        expect(res.status).toBe(404);
        expect(prismaMock.webhookSubscription.update).not.toHaveBeenCalled();
    });

    it("soft-deletes by deactivating the subscription and audits", async () => {
        prismaMock.webhookSubscription.findUnique.mockResolvedValue(sub());

        const res = await asOwner(request(app()).delete(`${BASE}/wh-1`));

        expect(res.status).toBe(200);
        expect(prismaMock.webhookSubscription.update).toHaveBeenCalledWith({
            where: { id: "wh-1" },
            data: { isActive: false },
        });
        expect(auditService.logWebhookDeleted).toHaveBeenCalledWith(OWNER, "wh-1", "c-1", expect.any(String), "tests");
    });

    it("forwards errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prismaMock.webhookSubscription.findUnique.mockRejectedValue(new Error("db down"));
        const res = await asOwner(request(app()).delete(`${BASE}/wh-1`));
        expect(res.status).toBe(500);
    });
});

describe("webhookRepository", () => {
    it("findByEventForClient only matches active subscriptions for that event on that client", async () => {
        prismaMock.webhookSubscription.findMany.mockResolvedValue([]);
        await webhookRepository.findByEventForClient("token.issued", "c-1");
        expect(prismaMock.webhookSubscription.findMany).toHaveBeenCalledWith({
            where: { events: { has: "token.issued" }, isActive: true, oauthClientId: "c-1" },
        });
    });

    it("recordDelivery stamps the delivery time and response status", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(NOW);
        await webhookRepository.recordDelivery("wh-1", 502);
        expect(prismaMock.webhookSubscription.update).toHaveBeenCalledWith({
            where: { id: "wh-1" },
            data: { lastDeliveryAt: NOW, lastResponseStatus: 502 },
        });
    });
});

describe("webhookService delivery", () => {
    it("deliverEventForApplication fans the event out to every OAuth client of the application", async () => {
        prismaMock.oAuthClient.findMany.mockResolvedValue([{ id: "c-1" }, { id: "c-2" }]);
        const perClient = vi.spyOn(webhookService, "deliverEventForClient").mockResolvedValue(undefined);

        await webhookService.deliverEventForApplication("consent.granted", "app-1", { userId: "u-1" });

        expect(prismaMock.oAuthClient.findMany).toHaveBeenCalledWith({
            where: { applicationId: "app-1" },
            select: { id: true },
        });
        expect(perClient.mock.calls).toEqual([
            ["consent.granted", "c-1", { userId: "u-1" }],
            ["consent.granted", "c-2", { userId: "u-1" }],
        ]);
    });

    it("deliverEventForClient signs the JSON payload with each subscription's decrypted secret", async () => {
        const secret = crypto.randomBytes(32).toString("hex");
        prismaMock.webhookSubscription.findMany.mockResolvedValue([
            sub({ id: "wh-1", url: "https://a.example", secret: packWebhookSecret(secret) }),
        ]);
        const send = vi.spyOn(webhookService, "sendToWebhook").mockResolvedValue(undefined);

        await webhookService.deliverEventForClient("user.created", "c-1", { userId: "u-1" });

        expect(prismaMock.webhookSubscription.findMany.mock.calls[0][0].where).toEqual({
            events: { has: "user.created" },
            isActive: true,
            oauthClientId: "c-1",
        });
        const [id, url, payload, usedSecret] = send.mock.calls[0];
        expect([id, url, usedSecret]).toEqual(["wh-1", "https://a.example", secret]);
        const parsed = JSON.parse(payload);
        expect(parsed).toMatchObject({ event: "user.created", data: { userId: "u-1" } });
        expect(parsed.id).toMatch(/^[0-9a-f-]{36}$/);
        expect(new Date(parsed.timestamp).toISOString()).toBe(parsed.timestamp);
    });

    it("deliverEventForClient never throws to its caller; a lookup failure is logged", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        prismaMock.webhookSubscription.findMany.mockRejectedValue(new Error("db down"));

        await expect(webhookService.deliverEventForClient("user.created", "c-1", {})).resolves.toBeUndefined();
        expect(consoleError).toHaveBeenCalledWith("Webhook delivery failed for event user.created:", expect.any(Error));
    });

    it("sendToWebhook POSTs once with an HMAC-SHA256 signature header and records the 2xx status", async () => {
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204 });
        global.fetch = fetchMock as any;
        const payload = JSON.stringify({ hello: "world" });

        await webhookService.sendToWebhook("wh-1", "https://a.example", payload, "s3cret");

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe("https://a.example");
        expect(init).toMatchObject({ method: "POST", body: payload });
        expect(init.headers["Content-Type"]).toBe("application/json");
        expect(init.headers["X-Webhook-Signature"]).toBe(
            crypto.createHmac("sha256", "s3cret").update(payload).digest("hex")
        );
        expect(prismaMock.webhookSubscription.update).toHaveBeenCalledTimes(1);
        expect(prismaMock.webhookSubscription.update.mock.calls[0][0].data.lastResponseStatus).toBe(204);
    });

    it("sendToWebhook retries after 1s on a non-2xx response and stops once delivery succeeds", async () => {
        vi.useFakeTimers();
        vi.spyOn(console, "error").mockImplementation(() => {});
        const fetchMock = vi
            .fn()
            .mockResolvedValueOnce({ ok: false, status: 500 })
            .mockResolvedValueOnce({ ok: true, status: 200 });
        global.fetch = fetchMock as any;

        const done = webhookService.sendToWebhook("wh-1", "https://a.example", "{}", "s");
        await vi.advanceTimersByTimeAsync(999);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        await done;

        expect(fetchMock).toHaveBeenCalledTimes(2);
        const statuses = prismaMock.webhookSubscription.update.mock.calls.map((c: any) => c[0].data.lastResponseStatus);
        expect(statuses).toEqual([500, 200]);
    });

    it("sendToWebhook gives up after 3 attempts (1s, then 5s backoff) and records a null status", async () => {
        vi.useFakeTimers();
        vi.spyOn(console, "error").mockImplementation(() => {});
        const fetchMock = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
        global.fetch = fetchMock as any;

        const done = webhookService.sendToWebhook("wh-1", "https://down.example", "{}", "s");
        await vi.advanceTimersByTimeAsync(1000);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(4999);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(1);
        await done;

        expect(fetchMock).toHaveBeenCalledTimes(3);
        expect(prismaMock.webhookSubscription.update).toHaveBeenCalledTimes(1);
        expect(prismaMock.webhookSubscription.update.mock.calls[0][0].data.lastResponseStatus).toBeNull();
    });

    it("verifySignature accepts the correct HMAC and rejects a same-length forgery", async () => {
        const payload = '{"event":"user.created"}';
        const good = crypto.createHmac("sha256", "k").update(payload).digest("hex");
        const forged = crypto.createHmac("sha256", "wrong-key").update(payload).digest("hex");

        expect(await webhookService.verifySignature(payload, good, "k")).toBe(true);
        expect(await webhookService.verifySignature(payload, forged, "k")).toBe(false);
    });

    it("verifySignature returns false (does not throw) for a signature of the wrong length", async () => {
        const payload = '{"event":"user.created"}';
        await expect(webhookService.verifySignature(payload, "short", "k")).resolves.toBe(false);
        await expect(webhookService.verifySignature(payload, "", "k")).resolves.toBe(false);
    });
});
