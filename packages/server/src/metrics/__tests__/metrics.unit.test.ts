import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * The metrics module end to end: the request-counting middleware, the service's arithmetic, and
 * both routes with their guards (the JSON view is internal-admin only; the Prometheus view needs
 * METRICS_TOKEN and does not exist without it).
 */

const envMock = vi.hoisted(() => ({ env: { METRICS_TOKEN: undefined as string | undefined } }));
vi.mock("../../lib/env.js", () => envMock);

// Stand-ins for the real guards (tested in their own suites): who the caller is comes from headers.
vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, res: any, next: any) =>
        req.get("x-test-user") ? next() : res.status(401).json({ error: "missing_token" }),
}));
vi.mock("../../middleware/admin-permission.middleware.js", () => ({
    requireInternalAdmin: (req: any, res: any, next: any) =>
        req.get("x-test-admin") ? next() : res.status(403).json({ error: "forbidden" }),
}));

import { metricsService } from "../metrics.service.js";
import { metricsMiddleware } from "../metrics.middleware.js";
import { metricsRoute } from "../metrics.routes.js";

const TOKEN = "m".repeat(40);

function app() {
    const a = express();
    a.use(metricsMiddleware);
    a.use("/metrics", metricsRoute);
    a.get("/boom", (_req, res) => {
        res.status(503).json({ error: "down" });
    });
    a.get("/ok", (_req, res) => {
        res.json({ ok: true });
    });
    return a;
}

beforeEach(() => {
    metricsService.reset();
    envMock.env.METRICS_TOKEN = TOKEN;
});

describe("metricsService", () => {
    it("counts requests per endpoint and errors per status", () => {
        metricsService.incrementRequest("/a");
        metricsService.incrementRequest("/a");
        metricsService.incrementRequest("/b");
        metricsService.incrementError("/a", "500");
        expect(metricsService.getMetrics()).toMatchObject({ totalRequests: 3, totalErrors: 1 });
        expect(metricsService.getRequestCounts()).toEqual({ "/a": 2, "/b": 1 });
        expect(metricsService.getErrorCounts()).toEqual({ "500": 1 });
    });

    it("averages response times over a rolling window of the last 1000", () => {
        metricsService.recordResponseTime(10);
        metricsService.recordResponseTime(21);
        expect(metricsService.getMetrics().averageResponseTime).toBe(16);

        metricsService.reset();
        metricsService.recordResponseTime(1_000_000); // pushed out of the window below
        for (let i = 0; i < 1000; i++) metricsService.recordResponseTime(5);
        expect(metricsService.getMetrics().averageResponseTime).toBe(5);
    });

    it("tracks each named counter", () => {
        metricsService.incrementTokenIssued();
        metricsService.incrementTokenRefreshed();
        metricsService.incrementFailedLogin();
        metricsService.incrementClientRegistered();
        metricsService.incrementJwksUnknownKidCacheHit();
        metricsService.incrementJwksUnknownKidCacheMiss();
        metricsService.incrementAccountLockout("single-source");
        metricsService.incrementAccountLockout("distributed");
        metricsService.incrementAccountLockout("distributed");
        metricsService.incrementRefreshTokenAbsoluteCeilingHit();
        metricsService.incrementPublicClientRefreshTokenSuppressed();
        metricsService.incrementSessionTokenLookup("hashed");
        metricsService.incrementSessionTokenLookup("legacy");
        metricsService.setActiveUsers(7);
        expect(metricsService.getMetrics()).toMatchObject({
            tokensIssued: 1,
            tokensRefreshed: 1,
            failedLogins: 1,
            clientsRegistered: 1,
            jwksUnknownKidCacheHits: 1,
            jwksUnknownKidCacheMisses: 1,
            accountLockoutsSingleSource: 1,
            accountLockoutsDistributed: 2,
            refreshTokenAbsoluteCeilingHits: 1,
            publicClientRefreshTokenSuppressed: 1,
            sessionTokenLookupsHashed: 1,
            sessionTokenLookupsLegacy: 1,
            activeUsers: 7,
        });
    });

    it("getMetrics returns a copy, not the live object", () => {
        const snapshot = metricsService.getMetrics();
        snapshot.totalRequests = 99;
        expect(metricsService.getMetrics().totalRequests).toBe(0);
    });
});

describe("metricsMiddleware", () => {
    it("counts every request and records 4xx/5xx responses as errors by status", async () => {
        await request(app()).get("/ok");
        await request(app()).get("/boom");
        expect(metricsService.getMetrics()).toMatchObject({ totalRequests: 2, totalErrors: 1 });
        expect(metricsService.getRequestCounts()).toEqual({ "/ok": 1, "/boom": 1 });
        expect(metricsService.getErrorCounts()).toEqual({ "503": 1 });
    });
});

describe("GET /metrics (JSON)", () => {
    it("requires a signed-in caller", async () => {
        const res = await request(app()).get("/metrics");
        expect(res.status).toBe(401);
    });

    it("requires an internal admin", async () => {
        const res = await request(app()).get("/metrics").set("x-test-user", "u1");
        expect(res.status).toBe(403);
    });

    it("returns the counters with per-endpoint and per-error breakdowns to an internal admin", async () => {
        metricsService.incrementTokenIssued();
        const res = await request(app()).get("/metrics").set("x-test-user", "u1").set("x-test-admin", "1");
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ tokensIssued: 1, requestCounts: { "/metrics": 1 }, errorCounts: {} });
    });
});

describe("GET /metrics/prometheus", () => {
    it("does not exist (404) when METRICS_TOKEN is not configured", async () => {
        envMock.env.METRICS_TOKEN = undefined;
        const res = await request(app()).get("/metrics/prometheus").set("Authorization", `Bearer ${TOKEN}`);
        expect(res.status).toBe(404);
        expect(res.text).not.toContain("http_requests_total");
    });

    it("refuses a scraper without the token, revealing no metrics", async () => {
        const res = await request(app()).get("/metrics/prometheus");
        expect(res.status).toBe(401);
        expect(res.headers["www-authenticate"]).toBe('Bearer realm="metrics"');
        expect(res.text).not.toContain("http_requests_total");
    });

    it("serves the Prometheus text format to a scraper with the token", async () => {
        metricsService.incrementTokenIssued();
        metricsService.incrementAccountLockout("distributed");
        const res = await request(app()).get("/metrics/prometheus").set("Authorization", `Bearer ${TOKEN}`);
        expect(res.status).toBe(200);
        expect(res.headers["content-type"]).toMatch(/^text\/plain/);
        expect(res.text).toContain("# TYPE http_requests_total counter");
        expect(res.text).toMatch(/^http_requests_total 1$/m);
        expect(res.text).toMatch(/^tokens_issued_total 1$/m);
    });
});
