import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding MFA-06 / Ticket SEC-032
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, POST /me/mfa/setup, /me/mfa/enable, and /me/mfa/verify-backup carried no
 * rate-limit middleware at all, unlike the closely related /verify-mfa (login-time) and
 * /me/mfa/disable routes — leaving TOTP/backup-code guessing unthrottled on these three. This
 * suite drives the mocked limiter to reject a request against each of the three routes,
 * confirming the route now enforces it (429, controller never reached) rather than a request
 * within the limit reaching the controller normally.
 */

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, _res: any, next: any) => {
        req.user = { id: "user-1", role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../middleware/rate-limit.middleware.js", () => ({
    rateLimitByIp: vi.fn((_type: string) => (_req: any, _res: any, next: any) => next()),
    rateLimitByUser: vi.fn((_type: string) => (_req: any, res: any, next: any) => {
        if ((globalThis as any).__rateLimitReject) {
            res.status(429).json({ error: "rate_limit_exceeded" });
            return;
        }
        next();
    }),
}));

// Auto-stub proxy: users.routes.ts references many handler methods on these controllers that
// this test never exercises — a Proxy returning a no-op Express handler for any property avoids
// hand-listing every one just to satisfy route registration.
function stubController() {
    return new Proxy(
        {},
        {
            get: () => (_req: any, res: any) => res.json({ ok: true }),
        }
    );
}

vi.mock("../auth.controller.js", () => ({ authController: stubController() }));

vi.mock("../profile.controller.js", () => {
    // Real (stable) mock functions for the routes under test — a Proxy's get() trap would
    // mint a NEW vi.fn() on every property access, so a later `expect(controller.x)` would
    // never refer to the same instance the route actually invoked.
    const mfaHandlers = {
        setupMfa: vi.fn((_req: any, res: any) => res.json({ ok: true })),
        enableMfa: vi.fn((_req: any, res: any) => res.json({ ok: true })),
        disableMfa: vi.fn((_req: any, res: any) => res.json({ ok: true })),
        verifyBackupCode: vi.fn((_req: any, res: any) => res.json({ ok: true })),
    };
    return {
        profileController: new Proxy(mfaHandlers, {
            get: (target, prop: string) =>
                prop in target ? (target as any)[prop] : (_req: any, res: any) => res.json({ ok: true }),
        }),
    };
});

vi.mock("../../email/verification.controller.js", () => ({
    verficationController: stubController(),
}));

vi.mock("../../security/security-verification.controller.js", () => ({
    securityVerificationController: stubController(),
}));

import { userRoutes } from "../users.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { profileController } from "../profile.controller.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/users", userRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("MFA setup/enable/verify-backup routes are rate limited (SEC-032 / MFA-06)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (globalThis as any).__rateLimitReject = false;
    });

    const routes: Array<{ path: string; handler: string }> = [
        { path: "/users/me/mfa/setup", handler: "setupMfa" },
        { path: "/users/me/mfa/enable", handler: "enableMfa" },
        { path: "/users/me/mfa/verify-backup", handler: "verifyBackupCode" },
    ];

    for (const { path, handler } of routes) {
        describe(`POST ${path}`, () => {
            it("a request within the limit reaches the controller", async () => {
                const res = await request(buildApp()).post(path).send({});

                expect(res.status).toBe(200);
                expect((profileController as any)[handler]).toHaveBeenCalled();
            });

            it("a request the limiter rejects never reaches the controller", async () => {
                (globalThis as any).__rateLimitReject = true;

                const res = await request(buildApp()).post(path).send({});

                expect(res.status).toBe(429);
                expect((profileController as any)[handler]).not.toHaveBeenCalled();
            });
        });
    }
});
