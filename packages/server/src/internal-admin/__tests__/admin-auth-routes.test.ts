import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding SESSION-02 (part 2 of 2) / Ticket SEC-046
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Path-scoping the admin app's cookies to /internal-admin only works if the admin frontend's own
 * login/session-check/logout calls are reachable under that same prefix — otherwise the browser
 * would never attach the cookie to them at all. This suite confirms the new
 * /internal-admin/auth/{login,verify-mfa,logout,me} aliases delegate to the exact same
 * controllers as /users/*, and — critically — that /login and /verify-mfa are reachable WITHOUT
 * passing internalAdminRoutes' blanket authenticate+requireInternalAdmin gate (a not-yet-
 * logged-in admin obviously can't satisfy that gate).
 */

vi.mock("../../users/auth.controller.js", () => ({
    authController: {
        login: vi.fn((_req: any, res: any) => res.json({ handler: "login" })),
        verifyMfa: vi.fn((_req: any, res: any) => res.json({ handler: "verifyMfa" })),
        logout: vi.fn((_req: any, res: any) => res.json({ handler: "logout" })),
    },
}));

vi.mock("../../users/profile.controller.js", () => ({
    profileController: {
        getMe: vi.fn((_req: any, res: any) => res.json({ handler: "getMe" })),
    },
}));

vi.mock("../../middleware/rate-limit.middleware.js", () => ({
    rateLimitByIp: vi.fn(() => (_req: any, _res: any, next: any) => next()),
}));

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: vi.fn((req: any, _res: any, next: any) => {
        req.user = { id: "user-1" };
        next();
    }),
}));

import { adminAuthRoutes } from "../admin-auth.routes.js";
import { authController } from "../../users/auth.controller.js";
import { profileController } from "../../users/profile.controller.js";
import { authenticate } from "../../middleware/auth.middleware.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/internal-admin/auth", adminAuthRoutes);
    return app;
}

describe("/internal-admin/auth/* routes delegate to the shared auth controllers (SEC-046 / SESSION-02)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("POST /internal-admin/auth/login reaches authController.login without requiring authentication first", async () => {
        const res = await request(buildApp())
            .post("/internal-admin/auth/login")
            .send({ email: "a@b.com", password: "pw" });

        expect(res.status).toBe(200);
        expect(res.body.handler).toBe("login");
        expect(authController.login).toHaveBeenCalled();
        expect(authenticate).not.toHaveBeenCalled();
    });

    it("POST /internal-admin/auth/verify-mfa reaches authController.verifyMfa without requiring authentication first", async () => {
        const res = await request(buildApp())
            .post("/internal-admin/auth/verify-mfa")
            .send({ userId: "u", totpCode: "123456" });

        expect(res.status).toBe(200);
        expect(res.body.handler).toBe("verifyMfa");
        expect(authenticate).not.toHaveBeenCalled();
    });

    it("POST /internal-admin/auth/logout requires authentication, then reaches authController.logout", async () => {
        const res = await request(buildApp()).post("/internal-admin/auth/logout").send({});

        expect(res.status).toBe(200);
        expect(res.body.handler).toBe("logout");
        expect(authenticate).toHaveBeenCalled();
        expect(authController.logout).toHaveBeenCalled();
    });

    it("GET /internal-admin/auth/me requires authentication, then reaches profileController.getMe", async () => {
        const res = await request(buildApp()).get("/internal-admin/auth/me");

        expect(res.status).toBe(200);
        expect(res.body.handler).toBe("getMe");
        expect(authenticate).toHaveBeenCalled();
        expect(profileController.getMe).toHaveBeenCalled();
    });
});
