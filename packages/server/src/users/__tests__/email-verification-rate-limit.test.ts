import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding EMAIL-01 / Ticket SEC-027
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, GET /verify-email and POST /me/send-verification carried no rate-limit
 * middleware at all, unlike every other sensitive/email-sending route in this file. This suite
 * confirms both routes are now gated by rateLimitByIp/rateLimitByUser("sensitive") — driving the
 * mocked limiter to reject a request confirms the route actually enforces it (429) rather than
 * reaching the controller, and a request within the limit still reaches it normally.
 */

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, _res: any, next: any) => {
        req.user = { id: "user-1", role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../middleware/rate-limit.middleware.js", () => ({
    rateLimitByIp: vi.fn((_type: string) => (_req: any, res: any, next: any) => {
        if ((globalThis as any).__rateLimitReject) {
            res.status(429).json({ error: "rate_limit_exceeded" });
            return;
        }
        next();
    }),
    rateLimitByUser: vi.fn((_type: string) => (_req: any, res: any, next: any) => {
        if ((globalThis as any).__rateLimitReject) {
            res.status(429).json({ error: "rate_limit_exceeded" });
            return;
        }
        next();
    }),
}));

// Auto-stub proxy: users.routes.ts references many handler methods on these controllers that
// this test never exercises — a Proxy returning a no-op Express handler for any property
// avoids hand-listing every one just to satisfy route registration.
function stubController() {
    return new Proxy(
        {},
        {
            get: () => (_req: any, res: any) => res.json({ ok: true }),
        }
    );
}

vi.mock("../auth.controller.js", () => ({ authController: stubController() }));

vi.mock("../profile.controller.js", () => ({ profileController: stubController() }));

vi.mock("../../email/verification.controller.js", () => ({
    verficationController: {
        sendVerification: vi.fn((_req: any, res: any) => res.json({ message: "sent" })),
        verifyEmail: vi.fn((_req: any, res: any) => res.json({ success: true })),
    },
}));

vi.mock("../../security/security-verification.controller.js", () => ({
    securityVerificationController: stubController(),
}));

import { userRoutes } from "../users.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { verficationController } from "../../email/verification.controller.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/users", userRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("Email verification routes — rate limited (SEC-027 / EMAIL-01)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (globalThis as any).__rateLimitReject = false;
    });

    describe("GET /verify-email", () => {
        it("a request within the limit reaches the controller", async () => {
            const res = await request(buildApp()).get("/users/verify-email").query({ token: "raw-token" });

            expect(res.status).toBe(200);
            expect(verficationController.verifyEmail).toHaveBeenCalled();
        });

        it("a request the limiter rejects never reaches the controller", async () => {
            (globalThis as any).__rateLimitReject = true;

            const res = await request(buildApp()).get("/users/verify-email").query({ token: "raw-token" });

            expect(res.status).toBe(429);
            expect(verficationController.verifyEmail).not.toHaveBeenCalled();
        });
    });

    describe("POST /me/send-verification", () => {
        it("a request within the limit reaches the controller", async () => {
            const res = await request(buildApp()).post("/users/me/send-verification");

            expect(res.status).toBe(200);
            expect(verficationController.sendVerification).toHaveBeenCalled();
        });

        it("a request the limiter rejects never reaches the controller", async () => {
            (globalThis as any).__rateLimitReject = true;

            const res = await request(buildApp()).post("/users/me/send-verification");

            expect(res.status).toBe(429);
            expect(verficationController.sendVerification).not.toHaveBeenCalled();
        });
    });
});
