import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding OAUTH-13 / ABUSE-01, Ticket SEC-015
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, GET /clients/:id/keys/.well-known/jwks.json — a public, unauthenticated route
 * — carried no rate limiting at all. This suite confirms the route is now gated by
 * rateLimitByIp("api"), driving the mocked limiter to reject a request and asserting the route
 * actually rejects it with 429 rather than reaching the controller.
 */

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (_req: any, _res: any, next: any) => next(),
}));

vi.mock("../../middleware/client.middleware.js", () => ({
    requireClient: (_req: any, _res: any, next: any) => next(),
}));

vi.mock("../jwks.controller.js", () => ({
    jwksController: {
        getJwks: vi.fn((_req: any, res: any) => res.json({ keys: [] })),
        listKeys: vi.fn((_req: any, res: any) => res.json([])),
        getHealth: vi.fn((_req: any, res: any) => res.json({})),
        rotateKeys: vi.fn((_req: any, res: any) => res.json({})),
        getKeyStatus: vi.fn((_req: any, res: any) => res.json({})),
    },
}));

vi.mock("../../middleware/rate-limit.middleware.js", () => ({
    rateLimitByIp: vi.fn((_type: string) => (req: any, res: any, next: any) => {
        (globalThis as any).__rateLimitCalls = ((globalThis as any).__rateLimitCalls ?? 0) + 1;
        if ((globalThis as any).__rateLimitReject) {
            res.status(429).json({ error: "rate_limit_exceeded" });
            return;
        }
        next();
    }),
}));

import { keyRoutes } from "../keys.routes.js";
import { jwksController } from "../jwks.controller.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";

function buildApp() {
    const app = express();
    app.use("/clients/:id/keys", keyRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("GET .../keys/.well-known/jwks.json — rate limited (SEC-015 / OAUTH-13 / ABUSE-01)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (globalThis as any).__rateLimitCalls = 0;
        (globalThis as any).__rateLimitReject = false;
    });

    it("a request within the limit reaches the controller", async () => {
        const res = await request(buildApp()).get("/clients/client-1/keys/.well-known/jwks.json");

        expect(res.status).toBe(200);
        expect(jwksController.getJwks).toHaveBeenCalled();
    });

    it("a request the limiter rejects never reaches the controller", async () => {
        (globalThis as any).__rateLimitReject = true;

        const res = await request(buildApp()).get("/clients/client-1/keys/.well-known/jwks.json");

        expect(res.status).toBe(429);
        expect(jwksController.getJwks).not.toHaveBeenCalled();
    });
});
