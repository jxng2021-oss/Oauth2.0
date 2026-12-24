import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";

/**
 * Regression coverage for Finding SESSION-07 (merged with MFA-05) / Ticket SEC-052
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, the legacy dashboard-login MFA-pending state was a bare-userId-keyed Redis
 * entry (mfa:pending:{userId}) with no proof that whoever completes step 2 (POST
 * /users/verify-mfa) is continuing the SAME login attempt that completed step 1 (POST
 * /users/login) — unlike the OAuth-flow security-step surface's sessionId:userId-scoped
 * binding. This suite drives the ticket's own required test against a real in-memory Redis
 * simulation: complete step 1 as user A, then attempt step 2 for user A's userId supplying only
 * a valid TOTP code with no (or a mismatched) challenge-token continuity; assert rejection.
 */

const { verifyTotp } = vi.hoisted(() => ({ verifyTotp: vi.fn() }));

vi.mock("../mfa.service.js", () => ({ mfaService: { verifyTotp } }));

vi.mock("../user.service.js", () => ({
    userServices: {
        validateCredentials: vi
            .fn()
            .mockResolvedValue({ id: "user-a", email: "a@example.com", role: "USER", mfaEnabled: true }),
        sanitize: (u: any) => u,
    },
}));

vi.mock("../../passkeys/passkey.repository.js", () => ({
    passkeyRepository: { countByUserId: vi.fn().mockResolvedValue(0) },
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

const { logMfaEvent, logMfaChallengeInvalid, logLogin } = vi.hoisted(() => ({
    logMfaEvent: vi.fn(),
    logMfaChallengeInvalid: vi.fn(),
    logLogin: vi.fn(),
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logMfaEvent, logMfaChallengeInvalid, logLogin },
}));

const redisStore = new Map<string, string>();

vi.mock("../../lib/redis.js", () => ({
    redis: {
        get: vi.fn((key: string) => Promise.resolve(redisStore.get(key) ?? null)),
        setex: vi.fn((key: string, _ttl: number, value: string) => {
            redisStore.set(key, value);
            return Promise.resolve("OK");
        }),
        del: vi.fn((key: string) => {
            redisStore.delete(key);
            return Promise.resolve(1);
        }),
    },
}));

vi.mock("../../oauth/services/consent-flow.service.js", () => ({ markSecurityFeatureSatisfied: vi.fn() }));
vi.mock("../../lib/prisma.js", () => ({
    prisma: { user: { findUnique: vi.fn().mockResolvedValue({ id: "user-a", email: "a@example.com", role: "USER" }) } },
}));
vi.mock("../google-auth.service.js", () => ({ googleAuthService: {} }));
vi.mock("../github-auth.service.js", () => ({ githubAuthService: {} }));
vi.mock("../../oauth/services/authorization-code.service.js", () => ({ authorizationCodeService: {} }));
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

describe("Legacy dashboard-login MFA step-2 requires challenge-token continuity (SEC-052 / SESSION-07)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        redisStore.clear();
    });

    it("login (step 1) returns a challengeToken, and verify-mfa (step 2) accepts it back", async () => {
        const loginRes = await request(buildApp())
            .post("/users/login")
            .send({ email: "a@example.com", password: "pw" });

        expect(loginRes.status).toBe(200);
        expect(loginRes.body.mfaRequired).toBe(true);
        expect(loginRes.body.challengeToken).toEqual(expect.any(String));
        expect(loginRes.body.challengeToken.length).toBeGreaterThanOrEqual(32);

        verifyTotp.mockResolvedValue(true);

        const verifyRes = await request(buildApp()).post("/users/verify-mfa").send({
            userId: "user-a",
            totpCode: "123456",
            challengeToken: loginRes.body.challengeToken,
        });

        expect(verifyRes.status).toBe(200);
    });

    it("ticket's required test: step 2 for user A's userId with a valid TOTP code but no matching challenge-token continuity is rejected", async () => {
        const loginRes = await request(buildApp())
            .post("/users/login")
            .send({ email: "a@example.com", password: "pw" });
        expect(loginRes.body.mfaRequired).toBe(true);

        verifyTotp.mockResolvedValue(true); // the TOTP code itself would be valid

        // A different, unrelated client context — no challengeToken from the real step 1 at all.
        const res = await request(buildApp()).post("/users/verify-mfa").send({
            userId: "user-a",
            totpCode: "123456",
            challengeToken: "attacker-guessed-or-fabricated-token",
        });

        expect(res.status).toBe(401);
        expect(res.body).toMatchObject({ error: "invalid_state" });
        expect(logMfaChallengeInvalid).toHaveBeenCalledWith("user-a", expect.anything(), undefined);
    });

    it("a challenge token issued for a DIFFERENT user cannot be reused to complete user A's step 2", async () => {
        // Simulate a separate pending entry for a different user (as if their own step 1 had run).
        const foreignToken = "foreign-users-challenge-token";
        redisStore.set(`mfa:pending:${foreignToken}`, JSON.stringify({ userId: "user-b" }));

        verifyTotp.mockResolvedValue(true);

        const res = await request(buildApp()).post("/users/verify-mfa").send({
            userId: "user-a",
            totpCode: "123456",
            challengeToken: foreignToken,
        });

        expect(res.status).toBe(401);
        expect(res.body).toMatchObject({ error: "invalid_state" });
        expect(logMfaChallengeInvalid).toHaveBeenCalledWith("user-a", expect.anything(), undefined);
    });

    it("verify-mfa rejects a request missing challengeToken entirely", async () => {
        const res = await request(buildApp()).post("/users/verify-mfa").send({ userId: "user-a", totpCode: "123456" });

        expect(res.status).toBe(400);
    });

    it("the challenge token is single-use — a second completion attempt with the same token is rejected", async () => {
        const loginRes = await request(buildApp())
            .post("/users/login")
            .send({ email: "a@example.com", password: "pw" });
        verifyTotp.mockResolvedValue(true);

        const first = await request(buildApp()).post("/users/verify-mfa").send({
            userId: "user-a",
            totpCode: "123456",
            challengeToken: loginRes.body.challengeToken,
        });
        expect(first.status).toBe(200);

        const second = await request(buildApp()).post("/users/verify-mfa").send({
            userId: "user-a",
            totpCode: "123456",
            challengeToken: loginRes.body.challengeToken,
        });
        expect(second.status).toBe(401);
    });
});
