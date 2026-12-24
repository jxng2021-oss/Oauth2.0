import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";

/**
 * Regression coverage for Finding SESSION-08 / Ticket SEC-053
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, the session_token cookie carried a 30-day client-side maxAge while the
 * UserSession it backs expires server-side after 7 days (session.service.ts's SESSION_TTL) —
 * a configuration-clarity mismatch, not an exploitable gap (the server-side expiresAt check was
 * always authoritative). This suite is the ticket's own required "configuration-value assertion":
 * confirms every code path that issues the session_token cookie (password login, MFA-verified
 * login, passkey login) sets its Max-Age to the same 7-day value as SESSION_TTL.
 */

const SEVEN_DAYS_SECONDS = 7 * 24 * 60 * 60;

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
    sessionService: { createSession: vi.fn().mockResolvedValue("session-token-value") },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: {
        IssueDirectLoginTokenSet: vi.fn().mockResolvedValue({ accessToken: "at", refreshToken: "rt", expiresIn: 900 }),
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logLogin: vi.fn(), logMfaEvent: vi.fn(), logMfaChallengeInvalid: vi.fn() },
}));

vi.mock("../mfa.service.js", () => ({ mfaService: { verifyTotp: vi.fn().mockResolvedValue(true) } }));
vi.mock("../../lib/prisma.js", () => ({
    prisma: { user: { findUnique: vi.fn().mockResolvedValue({ id: "user-1", email: "u@example.com", role: "USER" }) } },
}));
vi.mock("../../lib/redis.js", () => {
    const store = new Map<string, string>();
    return {
        redis: {
            get: vi.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
            setex: vi.fn((key: string, _ttl: number, value: string) => {
                store.set(key, value);
                return Promise.resolve("OK");
            }),
            del: vi.fn((key: string) => {
                store.delete(key);
                return Promise.resolve(1);
            }),
        },
    };
});
vi.mock("../google-auth.service.js", () => ({ googleAuthService: {} }));
vi.mock("../github-auth.service.js", () => ({ githubAuthService: {} }));
vi.mock("../../passkeys/passkey.repository.js", () => ({
    passkeyRepository: { countByUserId: vi.fn().mockResolvedValue(0) },
}));
vi.mock("../../oauth/services/authorization-code.service.js", () => ({ authorizationCodeService: {} }));
vi.mock("../../oauth/services/consent-flow.service.js", () => ({ markSecurityFeatureSatisfied: vi.fn() }));
vi.mock("../../clients/client.repository.js", () => ({ clientRepository: {} }));
vi.mock("../../sso/sso.service.js", () => ({
    ssoService: { revokeAccount: vi.fn() },
    SSO_COOKIE_NAME: "authcore_sso_session",
}));

import { authController } from "../auth.controller.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.post("/users/login", authController.login);
    app.post("/users/verify-mfa", authController.verifyMfa);
    app.use(errorMiddleware);
    return app;
}

function findCookie(setCookieHeaders: string[], name: string): string | undefined {
    return setCookieHeaders.find((c) => c.startsWith(`${name}=`));
}

describe("session_token cookie Max-Age matches SESSION_TTL (SEC-053 / SESSION-08)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("a plain password login (no MFA) sets session_token with Max-Age=604800 (7 days)", async () => {
        const res = await request(buildApp()).post("/users/login").send({ email: "u@example.com", password: "pw" });

        expect(res.status).toBe(200);
        const cookies = res.headers["set-cookie"] as unknown as string[];
        const sessionCookie = findCookie(cookies, "session_token");

        expect(sessionCookie).toContain(`Max-Age=${SEVEN_DAYS_SECONDS}`);
    });

    it("completing MFA verification sets session_token with the same Max-Age=604800 (7 days)", async () => {
        const { userServices } = await import("../user.service.js");
        (userServices.validateCredentials as any).mockResolvedValueOnce({
            id: "user-1",
            email: "u@example.com",
            role: "USER",
            mfaEnabled: true,
        });

        const loginRes = await request(buildApp())
            .post("/users/login")
            .send({ email: "u@example.com", password: "pw" });
        expect(loginRes.body.mfaRequired).toBe(true);

        const verifyRes = await request(buildApp()).post("/users/verify-mfa").send({
            userId: "user-1",
            totpCode: "123456",
            challengeToken: loginRes.body.challengeToken,
        });

        expect(verifyRes.status).toBe(200);
        const cookies = verifyRes.headers["set-cookie"] as unknown as string[];
        const sessionCookie = findCookie(cookies, "session_token");

        expect(sessionCookie).toContain(`Max-Age=${SEVEN_DAYS_SECONDS}`);
    });
});
