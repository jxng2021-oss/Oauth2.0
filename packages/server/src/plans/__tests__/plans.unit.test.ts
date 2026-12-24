import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Unit coverage for the public plans surface (plans.routes.ts -> plans.controller.ts ->
 * plans.service.ts -> plans.repository.ts) against a mocked Prisma client, plus the
 * repository's write helpers used by the internal-admin plan editor.
 */

const { prismaMock } = vi.hoisted(() => ({
    prismaMock: {
        plan: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
        planFeatureValue: { upsert: vi.fn() },
    },
}));

vi.mock("../../lib/prisma.js", () => ({ prisma: prismaMock }));

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, res: any, next: any) => {
        if (!req.header("x-test-user-id")) {
            res.status(401).json({ error: "missing_session" });
            return;
        }
        req.user = { id: req.header("x-test-user-id"), role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

import { plansRoutes } from "../plans.routes.js";
import { plansRepository } from "../plans.repository.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";

function app() {
    const a = express();
    a.use("/plans", plansRoutes);
    a.use(errorMiddleware);
    return a;
}

beforeEach(() => {
    vi.resetAllMocks();
});

describe("GET /plans", () => {
    it("requires authentication", async () => {
        const res = await request(app()).get("/plans");
        expect(res.status).toBe(401);
        expect(prismaMock.plan.findMany).not.toHaveBeenCalled();
    });

    it("returns pricing per plan and a plan-key -> featureKey -> value map, without internal ids", async () => {
        prismaMock.plan.findMany.mockResolvedValue([
            {
                id: "p-free",
                key: "free",
                priceMonthly: 0,
                priceAnnual: 0,
                sortOrder: 0,
                featureValues: [
                    { featureKey: "mau", value: "1k" },
                    { featureKey: "sso", value: "no" },
                ],
            },
            {
                id: "p-pro",
                key: "pro",
                priceMonthly: 2900,
                priceAnnual: null,
                sortOrder: 1,
                featureValues: [{ featureKey: "mau", value: "50k" }],
            },
            { id: "p-ent", key: "enterprise", priceMonthly: null, priceAnnual: null, sortOrder: 2, featureValues: [] },
        ]);

        const res = await request(app()).get("/plans").set("x-test-user-id", "u-1");

        expect(res.status).toBe(200);
        expect(prismaMock.plan.findMany).toHaveBeenCalledWith({
            orderBy: { sortOrder: "asc" },
            include: { featureValues: true },
        });
        expect(res.body).toEqual({
            plans: [
                { key: "free", priceMonthly: 0, priceAnnual: 0 },
                { key: "pro", priceMonthly: 2900, priceAnnual: null },
                { key: "enterprise", priceMonthly: null, priceAnnual: null },
            ],
            features: {
                free: { mau: "1k", sso: "no" },
                pro: { mau: "50k" },
                enterprise: {},
            },
        });
    });

    it("forwards repository errors as 500", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        prismaMock.plan.findMany.mockRejectedValue(new Error("db down"));
        const res = await request(app()).get("/plans").set("x-test-user-id", "u-1");
        expect(res.status).toBe(500);
        expect(res.body.error).toBe("internal_server_error");
    });
});

describe("plansRepository", () => {
    it("findById looks up a single plan by id", async () => {
        prismaMock.plan.findUnique.mockResolvedValue({ id: "p-pro" });
        expect(await plansRepository.findById("p-pro")).toEqual({ id: "p-pro" });
        expect(prismaMock.plan.findUnique).toHaveBeenCalledWith({ where: { id: "p-pro" } });
    });

    it("findByIdWithFeatures includes feature values", async () => {
        await plansRepository.findByIdWithFeatures("p-pro");
        expect(prismaMock.plan.findUnique).toHaveBeenCalledWith({
            where: { id: "p-pro" },
            include: { featureValues: true },
        });
    });

    it("updatePricing writes both price fields", async () => {
        await plansRepository.updatePricing("p-pro", { priceMonthly: 100, priceAnnual: null });
        expect(prismaMock.plan.update).toHaveBeenCalledWith({
            where: { id: "p-pro" },
            data: { priceMonthly: 100, priceAnnual: null },
        });
    });

    it("upsertFeatureValue upserts on the (planId, featureKey) compound key", async () => {
        await plansRepository.upsertFeatureValue("p-pro", "mau", "100k");
        expect(prismaMock.planFeatureValue.upsert).toHaveBeenCalledWith({
            where: { planId_featureKey: { planId: "p-pro", featureKey: "mau" } },
            update: { value: "100k" },
            create: { planId: "p-pro", featureKey: "mau", value: "100k" },
        });
    });
});
