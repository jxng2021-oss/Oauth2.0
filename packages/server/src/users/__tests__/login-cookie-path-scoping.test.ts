import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";

/**
 * Regression coverage for Finding SESSION-02 (part 2 of 2) / Ticket SEC-046
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, no cookie set a Path, so admin_access_token/admin_refresh_token were sent by
 * the browser on requests to any of the API's routes regardless of which app's script initiated
 * the request — a leaked/misdirected admin cookie could reach /internal-admin/* actions from any
 * origin. This suite drives the closest verifiable equivalent of the ticket's own required test
 * (real per-app origins don't exist without subdomain separation — the ticket's own text
 * acknowledges the full test is "verifiable once genuine per-app origins exist"): confirms
 * POST /users/login issues admin_access_token/admin_refresh_token with an explicit
 * Path=/internal-admin Set-Cookie attribute when the request's Origin resolves to "admin", while
 * console/accounts logins keep Path=/ unchanged — and that logout clears each with the matching
 * path.
 */

vi.mock("../../lib/env.js", () => ({
    env: {
        ACCOUNTS_URL: "http://localhost:3000",
        CONSOLE_URL: "http://localhost:3001",
        ADMIN_URL: "http://localhost:3003",
        OAUTH_URL: "http://localhost:3002",
    },
}));

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, _res: any, next: any) => {
        req.user = { id: "user-1", role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../middleware/rate-limit.middleware.js", () => ({
    rateLimitByIp: vi.fn(() => (_req: any, _res: any, next: any) => next()),
    rateLimitByUser: vi.fn(() => (_req: any, _res: any, next: any) => next()),
}));

vi.mock("../user.service.js", () => ({
    userServices: {
        validateCredentials: vi
            .fn()
            .mockResolvedValue({ id: "user-1", email: "u@example.com", role: "USER", mfaEnabled: false }),
        sanitize: (u: any) => u,
    },
}));

vi.mock("../../clients/system-client.service.js", () => ({
    systemClientService: {
        getGlobalSystemClient: vi.fn().mockResolvedValue({ id: "sys-client-row", clientId: "sys-client" }),
    },
}));

vi.mock("../../session/session.service.js", () => ({
    sessionService: { createSession: vi.fn().mockResolvedValue("session-token-value"), revokeSessionByToken: vi.fn() },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: {
        IssueDirectLoginTokenSet: vi.fn().mockResolvedValue({ accessToken: "at", refreshToken: "rt", expiresIn: 900 }),
        revokeToken: vi.fn().mockResolvedValue(null),
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logLogin: vi.fn(),
        logSessionRevoked: vi.fn(),
        logTokenRevoked: vi.fn(),
        logSsoSessionRevoked: vi.fn(),
    },
}));

vi.mock("../../sso/sso.service.js", () => ({
    ssoService: { revokeAccount: vi.fn().mockResolvedValue(false) },
    SSO_COOKIE_NAME: "authcore_sso_session",
}));

vi.mock("../mfa.service.js", () => ({ mfaService: {} }));
vi.mock("../../lib/prisma.js", () => ({ prisma: {} }));
vi.mock("../../lib/redis.js", () => ({ redis: { get: vi.fn(), setex: vi.fn(), del: vi.fn() } }));
vi.mock("../google-auth.service.js", () => ({ googleAuthService: {} }));
vi.mock("../github-auth.service.js", () => ({ githubAuthService: {} }));
vi.mock("../../passkeys/passkey.repository.js", () => ({
    passkeyRepository: { countByUserId: vi.fn().mockResolvedValue(0) },
}));
vi.mock("../../oauth/services/authorization-code.service.js", () => ({ authorizationCodeService: {} }));
vi.mock("../../oauth/services/consent-flow.service.js", () => ({ markSecurityFeatureSatisfied: vi.fn() }));
vi.mock("../../clients/client.repository.js", () => ({ clientRepository: {} }));

import { authController } from "../auth.controller.js";
import { authenticate } from "../../middleware/auth.middleware.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.post("/users/login", authController.login);
    app.post("/users/logout", authenticate, authController.logout);
    app.use(errorMiddleware);
    return app;
}

function findCookie(setCookieHeaders: string[], name: string): string | undefined {
    return setCookieHeaders.find((c) => c.startsWith(`${name}=`));
}

describe("Login/logout cookies are Path-scoped for the admin app (SEC-046 / SESSION-02)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("a login from the admin app's origin sets admin_access_token/admin_refresh_token with Path=/internal-admin", async () => {
        const res = await request(buildApp())
            .post("/users/login")
            .set("Origin", "http://localhost:3003")
            .send({ email: "admin@example.com", password: "password" });

        expect(res.status).toBe(200);
        const cookies = res.headers["set-cookie"] as unknown as string[];

        const access = findCookie(cookies, "admin_access_token");
        const refresh = findCookie(cookies, "admin_refresh_token");
        expect(access).toContain("Path=/internal-admin");
        expect(refresh).toContain("Path=/internal-admin");
    });

    it("a login from the accounts app's origin keeps accounts_access_token/accounts_refresh_token at Path=/", async () => {
        const res = await request(buildApp())
            .post("/users/login")
            .set("Origin", "http://localhost:3000")
            .send({ email: "user@example.com", password: "password" });

        expect(res.status).toBe(200);
        const cookies = res.headers["set-cookie"] as unknown as string[];

        const access = findCookie(cookies, "accounts_access_token");
        const refresh = findCookie(cookies, "accounts_refresh_token");
        expect(access).toContain("Path=/");
        expect(access).not.toContain("Path=/internal-admin");
        expect(refresh).toContain("Path=/");
        expect(refresh).not.toContain("Path=/internal-admin");
    });

    it("a login from the console app's origin keeps console_access_token/console_refresh_token at Path=/", async () => {
        const res = await request(buildApp())
            .post("/users/login")
            .set("Origin", "http://localhost:3001")
            .send({ email: "user@example.com", password: "password" });

        expect(res.status).toBe(200);
        const cookies = res.headers["set-cookie"] as unknown as string[];

        const access = findCookie(cookies, "console_access_token");
        expect(access).toContain("Path=/");
        expect(access).not.toContain("Path=/internal-admin");
    });

    it("logout clears the admin cookies using the same Path they were set with", async () => {
        const res = await request(buildApp())
            .post("/users/logout")
            .set("Origin", "http://localhost:3003")
            .set("Cookie", ["admin_access_token=x", "admin_refresh_token=y"]);

        expect(res.status).toBe(200);
        const cookies = res.headers["set-cookie"] as unknown as string[];

        const access = findCookie(cookies, "admin_access_token");
        const refresh = findCookie(cookies, "admin_refresh_token");
        expect(access).toContain("Path=/internal-admin");
        expect(refresh).toContain("Path=/internal-admin");

        // session_token is deliberately unscoped, shared across every app by design.
        const sessionCookie = findCookie(cookies, "session_token");
        expect(sessionCookie).toContain("Path=/");
        expect(sessionCookie).not.toContain("Path=/internal-admin");
    });
});
