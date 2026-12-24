import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Unit coverage for the health endpoints (health.routes/controller/service): each dependency
 * check (Postgres query, Redis PING, signing-key table) maps to true/false, the aggregate
 * status drives 200 vs 503, and liveness never touches dependencies.
 */

vi.mock("../../lib/prisma.js", () => ({
    prisma: { $queryRaw: vi.fn(), signingKey: { count: vi.fn() } },
}));

vi.mock("../../lib/redis.js", () => ({
    redis: { ping: vi.fn() },
}));

import { healthRoutes } from "../health.routes.js";
import { healthService } from "../health.service.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";

function buildApp() {
    const app = express();
    app.use("/health", healthRoutes);
    app.use(errorMiddleware);
    return app;
}

function allHealthy() {
    (prisma.$queryRaw as any).mockResolvedValue([{ "?column?": 1 }]);
    (redis.ping as any).mockResolvedValue("PONG");
    (prisma.signingKey.count as any).mockResolvedValue(3);
}

describe("healthService", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        allHealthy();
    });

    it("reports every dependency healthy", async () => {
        await expect(healthService.getHealthStatus()).resolves.toEqual({ database: true, redis: true, keys: true });
        await expect(healthService.isReady()).resolves.toBe(true);
    });

    it("checkDatabase is false when the query throws", async () => {
        (prisma.$queryRaw as any).mockRejectedValue(new Error("ECONNREFUSED"));
        await expect(healthService.checkDatabase()).resolves.toBe(false);
    });

    it("checkRedis is false on an unexpected PING reply or an error", async () => {
        (redis.ping as any).mockResolvedValueOnce("LOADING");
        await expect(healthService.checkRedis()).resolves.toBe(false);
        (redis.ping as any).mockRejectedValueOnce(new Error("down"));
        await expect(healthService.checkRedis()).resolves.toBe(false);
    });

    it("checkKeys is false when the signing_keys table is unreachable", async () => {
        (prisma.signingKey.count as any).mockRejectedValue(new Error("relation does not exist"));
        await expect(healthService.checkKeys()).resolves.toBe(false);
    });

    it("isReady is false if any single dependency is down", async () => {
        (redis.ping as any).mockRejectedValue(new Error("down"));
        await expect(healthService.isReady()).resolves.toBe(false);
    });
});

describe("health routes", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        allHealthy();
    });

    it("GET /health returns 200 healthy with each check, uptime and an ISO timestamp", async () => {
        const res = await request(buildApp()).get("/health");
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ status: "healthy", database: true, redis: true, keys: true });
        expect(typeof res.body.uptime).toBe("number");
        expect(new Date(res.body.timestamp).toISOString()).toBe(res.body.timestamp);
        expect(typeof res.body.version).toBe("string");
    });

    it("GET /health returns 503 unhealthy naming the failing dependency", async () => {
        (prisma.$queryRaw as any).mockRejectedValue(new Error("down"));
        const res = await request(buildApp()).get("/health");
        expect(res.status).toBe(503);
        expect(res.body).toMatchObject({ status: "unhealthy", database: false, redis: true, keys: true });
    });

    it("GET /health falls back to version 1.0.0 when npm_package_version is not set", async () => {
        const prev = process.env.npm_package_version;
        delete process.env.npm_package_version;
        try {
            const res = await request(buildApp()).get("/health");
            expect(res.body.version).toBe("1.0.0");
        } finally {
            if (prev !== undefined) process.env.npm_package_version = prev;
        }
    });

    it("GET /health passes an unexpected failure to the error handler", async () => {
        const spy = vi.spyOn(healthService, "getHealthStatus").mockRejectedValueOnce(new Error("boom"));
        const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        const res = await request(buildApp()).get("/health");
        expect(res.status).toBe(500);
        spy.mockRestore();
        errSpy.mockRestore();
    });

    it("GET /health/readiness is 200 when ready and 503 when not", async () => {
        expect((await request(buildApp()).get("/health/readiness")).body).toEqual({ ready: true });
        (prisma.signingKey.count as any).mockRejectedValue(new Error("down"));
        const res = await request(buildApp()).get("/health/readiness");
        expect(res.status).toBe(503);
        expect(res.body).toEqual({ ready: false });
    });

    it("GET /health/readiness passes an unexpected failure to the error handler", async () => {
        const spy = vi.spyOn(healthService, "isReady").mockRejectedValueOnce(new Error("boom"));
        const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        expect((await request(buildApp()).get("/health/readiness")).status).toBe(500);
        spy.mockRestore();
        errSpy.mockRestore();
    });

    it("GET /health/liveness is always alive and does not touch dependencies", async () => {
        const res = await request(buildApp()).get("/health/liveness");
        expect(res.status).toBe(200);
        expect(res.body.status).toBe("alive");
        expect(prisma.$queryRaw).not.toHaveBeenCalled();
        expect(redis.ping).not.toHaveBeenCalled();
    });
});
