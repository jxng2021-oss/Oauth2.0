import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";

/**
 * Unit coverage for the public/authenticated auth endpoints in users.routes.ts, driven through
 * the real router and auth.controller.ts: signup start/verify/resend, password login (direct
 * and MFA-gated, including the hosted-OAuth sessionId branch), MFA step 2 (challenge-token
 * continuity, TOTP vs backup code), logout (refresh-token / session / SSO revocation and cookie
 * clearing) and the Google/GitHub social-login redirects and callbacks. Services and the
 * persistence layer are mocked at their module boundary.
 */

const store = vi.hoisted(() => new Map<string, string>());

vi.mock("../../lib/redis.js", () => ({
    redis: {
        setex: vi.fn(async (k: string, _ttl: number, v: string) => {
            store.set(k, v);
            return "OK";
        }),
        get: vi.fn(async (k: string) => store.get(k) ?? null),
        del: vi.fn(async (k: string) => (store.delete(k) ? 1 : 0)),
    },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: { user: { findUnique: vi.fn() }, userConsent: { findMany: vi.fn(), updateMany: vi.fn() } },
}));

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, res: any, next: any) => {
        const id = req.header("x-test-user-id");
        if (!id) {
            res.status(401).json({ error: "missing_session" });
            return;
        }
        req.user = { id, role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../middleware/rate-limit.middleware.js", () => ({
    rateLimitByIp: () => (_req: any, _res: any, next: any) => next(),
    rateLimitByUser: () => (_req: any, _res: any, next: any) => next(),
}));

vi.mock("../user.service.js", () => ({
    userServices: {
        startSignup: vi.fn(),
        verifySignupCode: vi.fn(),
        resendSignupCode: vi.fn(),
        validateCredentials: vi.fn(),
        sanitize: vi.fn(({ passwordHash, mfaSecret, ...safe }: any) => safe),
    },
}));

vi.mock("../mfa.service.js", () => ({
    mfaService: { verifyBackupCode: vi.fn(), verifyTotp: vi.fn() },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: { IssueDirectLoginTokenSet: vi.fn(), revokeToken: vi.fn() },
}));

vi.mock("../../session/session.service.js", () => ({
    sessionService: { createSession: vi.fn(), revokeSessionByToken: vi.fn() },
}));

vi.mock("../google-auth.service.js", () => ({
    googleAuthService: { getAuthUrl: vi.fn(), consumeState: vi.fn(), exchangeCode: vi.fn(), findOrCreateUser: vi.fn() },
}));

vi.mock("../github-auth.service.js", () => ({
    githubAuthService: { getAuthUrl: vi.fn(), consumeState: vi.fn(), exchangeCode: vi.fn(), findOrCreateUser: vi.fn() },
}));

vi.mock("../../clients/system-client.service.js", () => ({
    systemClientService: {
        getGlobalSystemClient: vi.fn(async () => ({ id: "sys-oauth-id", clientId: "sys-public-id" })),
    },
}));

vi.mock("../../passkeys/passkey.repository.js", () => ({
    passkeyRepository: { countByUserId: vi.fn() },
}));

vi.mock("../../oauth/services/authorization-code.service.js", () => ({
    authorizationCodeService: { getOAuthSession: vi.fn() },
}));

vi.mock("../../oauth/services/consent-flow.service.js", () => ({
    markSecurityFeatureSatisfied: vi.fn(),
}));

vi.mock("../../clients/client.repository.js", () => ({
    clientRepository: { findByClientId: vi.fn() },
}));

vi.mock("../../sso/sso.service.js", () => ({
    ssoService: { revokeAccount: vi.fn() },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logLogin: vi.fn(),
        logMfaChallengeInvalid: vi.fn(),
        logMfaEvent: vi.fn(),
        logTokenRevoked: vi.fn(),
        logSessionRevoked: vi.fn(),
        logSsoSessionRevoked: vi.fn(),
    },
}));

// Routes in this router that belong to other controllers — exercised in their own suites.
vi.mock("../profile.controller.js", () => ({
    profileController: new Proxy({}, { get: () => (_q: any, r: any) => r.sendStatus(204) }),
}));
vi.mock("../../email/verification.controller.js", () => ({
    verficationController: { sendVerification: vi.fn(), verifyEmail: vi.fn() },
}));
vi.mock("../../security/security-verification.controller.js", () => ({
    securityVerificationController: { request: vi.fn(), confirm: vi.fn() },
}));

import { userRoutes } from "../users.routes.js";
import { errorMiddleware, AppError } from "../../middleware/error.middleware.js";
import { env } from "../../lib/env.js";
import { prisma } from "../../lib/prisma.js";
import { userServices } from "../user.service.js";
import { mfaService } from "../mfa.service.js";
import { tokenService } from "../../token/index.js";
import { sessionService } from "../../session/session.service.js";
import { googleAuthService } from "../google-auth.service.js";
import { githubAuthService } from "../github-auth.service.js";
import { passkeyRepository } from "../../passkeys/passkey.repository.js";
import { authorizationCodeService } from "../../oauth/services/authorization-code.service.js";
import { markSecurityFeatureSatisfied } from "../../oauth/services/consent-flow.service.js";
import { clientRepository } from "../../clients/client.repository.js";
import { ssoService } from "../../sso/sso.service.js";
import { auditService } from "../../audit/audit.service.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use("/users", userRoutes);
    app.use(errorMiddleware);
    return app;
}

const USER = {
    id: "u1",
    email: "alice@example.com",
    role: "USER",
    isActive: true,
    mfaEnabled: false,
    passwordHash: "$2b$hash",
    mfaSecret: "secret",
};

function cookieMap(res: request.Response): Record<string, string> {
    const raw = res.headers["set-cookie"] as unknown as string[] | undefined;
    const out: Record<string, string> = {};
    for (const c of raw ?? []) {
        const [pair] = c.split(";");
        const idx = pair.indexOf("=");
        out[pair.slice(0, idx)] = c;
    }
    return out;
}

describe("auth controller", () => {
    let app: express.Express;

    beforeEach(() => {
        vi.clearAllMocks();
        store.clear();
        app = buildApp();
        (sessionService.createSession as any).mockResolvedValue("sess-tok");
        (tokenService.IssueDirectLoginTokenSet as any).mockResolvedValue({ accessToken: "at", refreshToken: "rt" });
    });

    describe("POST /users/signup/start", () => {
        it("validates the body and starts the signup, echoing the email", async () => {
            const body = { email: "a@b.co", username: "alice", password: "longenough" };
            const res = await request(app).post("/users/signup/start").send(body);
            expect(res.status).toBe(200);
            expect(res.body).toEqual({ message: "Verification code sent", email: "a@b.co" });
            expect(userServices.startSignup).toHaveBeenCalledWith(body);
        });

        it("rejects an invalid email with 400 validation_error", async () => {
            const res = await request(app)
                .post("/users/signup/start")
                .send({ email: "nope", username: "alice", password: "longenough" });
            expect(res.status).toBe(400);
            expect(res.body.error).toBe("validation_error");
            expect(userServices.startSignup).not.toHaveBeenCalled();
        });

        it("surfaces service errors such as email_taken", async () => {
            (userServices.startSignup as any).mockRejectedValue(new AppError(409, "email_taken", "taken"));
            const res = await request(app)
                .post("/users/signup/start")
                .send({ email: "a@b.co", username: "alice", password: "longenough" });
            expect(res.status).toBe(409);
            expect(res.body.error).toBe("email_taken");
        });
    });

    describe("POST /users/signup/verify", () => {
        it("creates the account and returns the sanitized user with 201", async () => {
            (userServices.verifySignupCode as any).mockResolvedValue(USER);
            const res = await request(app)
                .post("/users/signup/verify")
                .send({ email: "alice@example.com", code: "123456" });
            expect(res.status).toBe(201);
            expect(res.body.user).not.toHaveProperty("passwordHash");
            expect(res.body.user).not.toHaveProperty("mfaSecret");
            expect(res.body.user.id).toBe("u1");
            expect(userServices.verifySignupCode).toHaveBeenCalledWith("alice@example.com", "123456");
        });

        it("rejects a code that is not exactly 6 characters", async () => {
            const res = await request(app)
                .post("/users/signup/verify")
                .send({ email: "alice@example.com", code: "123" });
            expect(res.status).toBe(400);
            expect(userServices.verifySignupCode).not.toHaveBeenCalled();
        });

        it("passes an invalid_code error through", async () => {
            (userServices.verifySignupCode as any).mockRejectedValue(new AppError(400, "invalid_code", "x"));
            const res = await request(app)
                .post("/users/signup/verify")
                .send({ email: "alice@example.com", code: "123456" });
            expect(res.body.error).toBe("invalid_code");
        });
    });

    describe("POST /users/signup/resend", () => {
        it("resends the code for a valid email", async () => {
            const res = await request(app).post("/users/signup/resend").send({ email: "alice@example.com" });
            expect(res.status).toBe(200);
            expect(userServices.resendSignupCode).toHaveBeenCalledWith("alice@example.com");
        });

        it("rejects a missing email", async () => {
            const res = await request(app).post("/users/signup/resend").send({});
            expect(res.status).toBe(400);
        });

        it("passes signup_not_found through", async () => {
            (userServices.resendSignupCode as any).mockRejectedValue(new AppError(400, "signup_not_found", "x"));
            const res = await request(app).post("/users/signup/resend").send({ email: "alice@example.com" });
            expect(res.body.error).toBe("signup_not_found");
        });
    });

    describe("POST /users/login", () => {
        it("rejects a malformed body", async () => {
            const res = await request(app).post("/users/login").send({ email: "alice@example.com" });
            expect(res.status).toBe(400);
            expect(userServices.validateCredentials).not.toHaveBeenCalled();
        });

        it("returns 401 when credentials are invalid and sets no cookies", async () => {
            (userServices.validateCredentials as any).mockRejectedValue(
                new AppError(401, "invalid_credentials", "bad")
            );
            const res = await request(app).post("/users/login").send({ email: "alice@example.com", password: "x" });
            expect(res.status).toBe(401);
            expect(res.headers["set-cookie"]).toBeUndefined();
        });

        it("without MFA: creates a session, issues system-client tokens and sets accounts cookies on Path=/", async () => {
            (userServices.validateCredentials as any).mockResolvedValue(USER);

            const res = await request(app)
                .post("/users/login")
                .set("User-Agent", "agent-x")
                .send({ email: "alice@example.com", password: "pw" });

            expect(res.status).toBe(200);
            expect(res.body.user.id).toBe("u1");
            expect(res.body.user).not.toHaveProperty("passwordHash");
            expect(userServices.validateCredentials).toHaveBeenCalledWith(
                "alice@example.com",
                "pw",
                expect.any(String),
                "agent-x"
            );
            expect(sessionService.createSession).toHaveBeenCalledWith("u1", "agent-x", expect.any(String));
            expect(tokenService.IssueDirectLoginTokenSet).toHaveBeenCalledWith({
                userId: "u1",
                oauthClientId: "sys-oauth-id",
                publicClientId: "sys-public-id",
                role: "USER",
                email: "alice@example.com",
            });
            const cookies = cookieMap(res);
            expect(cookies.session_token).toMatch(/^session_token=sess-tok;.*HttpOnly/);
            expect(cookies.accounts_access_token).toMatch(/accounts_access_token=at;.*Path=\//);
            expect(cookies.accounts_refresh_token).toMatch(/accounts_refresh_token=rt;/);
            expect(cookies.accounts_access_token).toMatch(/Max-Age=900/);
            expect(auditService.logLogin).toHaveBeenCalledWith("u1", expect.any(String), "agent-x");
        });

        it("scopes admin-origin cookies to /internal-admin", async () => {
            (userServices.validateCredentials as any).mockResolvedValue(USER);
            const res = await request(app)
                .post("/users/login")
                .set("Origin", new URL(env.ADMIN_URL).origin)
                .send({ email: "alice@example.com", password: "pw" });
            const cookies = cookieMap(res);
            expect(cookies.admin_access_token).toMatch(/Path=\/internal-admin/);
            expect(cookies.admin_refresh_token).toMatch(/Path=\/internal-admin/);
        });

        it("with MFA: returns a challenge token stored in Redis instead of issuing tokens", async () => {
            (userServices.validateCredentials as any).mockResolvedValue({ ...USER, mfaEnabled: true });
            (passkeyRepository.countByUserId as any).mockResolvedValue(0);

            const res = await request(app).post("/users/login").send({ email: "alice@example.com", password: "pw" });

            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({ mfaRequired: true, userId: "u1", hasPasskey: false });
            expect(res.body.challengeToken).toMatch(/^[0-9a-f]{64}$/);
            expect(JSON.parse(store.get(`mfa:pending:${res.body.challengeToken}`)!)).toEqual({ userId: "u1" });
            expect(sessionService.createSession).not.toHaveBeenCalled();
            expect(res.headers["set-cookie"]).toBeUndefined();
        });

        it("with MFA and a registered passkey: reports hasPasskey true", async () => {
            (userServices.validateCredentials as any).mockResolvedValue({ ...USER, mfaEnabled: true });
            (passkeyRepository.countByUserId as any).mockResolvedValue(2);
            const res = await request(app).post("/users/login").send({ email: "alice@example.com", password: "pw" });
            expect(res.body.hasPasskey).toBe(true);
        });

        it("hosted OAuth login for an application with MFA off skips the personal MFA prompt", async () => {
            (userServices.validateCredentials as any).mockResolvedValue({ ...USER, mfaEnabled: true });
            (authorizationCodeService.getOAuthSession as any).mockResolvedValue({ clientId: "client-x" });
            (clientRepository.findByClientId as any).mockResolvedValue({ application: { mfaEnabled: false } });

            const res = await request(app)
                .post("/users/login")
                .send({ email: "alice@example.com", password: "pw", sessionId: "s1" });

            expect(res.body.mfaRequired).toBeUndefined();
            expect(res.body.user.id).toBe("u1");
            expect(authorizationCodeService.getOAuthSession).toHaveBeenCalledWith("s1");
            expect(clientRepository.findByClientId).toHaveBeenCalledWith("client-x");
        });

        it("hosted OAuth login with an unknown client also skips the personal MFA prompt", async () => {
            (userServices.validateCredentials as any).mockResolvedValue({ ...USER, mfaEnabled: true });
            (authorizationCodeService.getOAuthSession as any).mockResolvedValue({ clientId: "client-x" });
            (clientRepository.findByClientId as any).mockResolvedValue(null);
            const res = await request(app)
                .post("/users/login")
                .send({ email: "alice@example.com", password: "pw", sessionId: "s1" });
            expect(res.body.mfaRequired).toBeUndefined();
        });

        it("hosted OAuth login for an application with MFA on still requires personal MFA", async () => {
            (userServices.validateCredentials as any).mockResolvedValue({ ...USER, mfaEnabled: true });
            (authorizationCodeService.getOAuthSession as any).mockResolvedValue({ clientId: "client-x" });
            (clientRepository.findByClientId as any).mockResolvedValue({ application: { mfaEnabled: true } });
            (passkeyRepository.countByUserId as any).mockResolvedValue(0);

            const res = await request(app)
                .post("/users/login")
                .send({ email: "alice@example.com", password: "pw", sessionId: "s1" });

            expect(res.body.mfaRequired).toBe(true);
        });

        it("an invalid OAuth sessionId does not fail the login and keeps MFA enforced", async () => {
            (userServices.validateCredentials as any).mockResolvedValue({ ...USER, mfaEnabled: true });
            (authorizationCodeService.getOAuthSession as any).mockRejectedValue(
                new AppError(400, "invalid_session", "x")
            );
            (passkeyRepository.countByUserId as any).mockResolvedValue(0);

            const res = await request(app)
                .post("/users/login")
                .send({ email: "alice@example.com", password: "pw", sessionId: "bad" });

            expect(res.status).toBe(200);
            expect(res.body.mfaRequired).toBe(true);
        });
    });

    describe("POST /users/verify-mfa", () => {
        function seedChallenge(token = "chal-1", userId = "u1") {
            store.set(`mfa:pending:${token}`, JSON.stringify({ userId }));
        }

        it.each([
            [{ challengeToken: "c", totpCode: "123456" }],
            [{ userId: "u1", totpCode: "123456" }],
            [{ userId: "u1", challengeToken: "c" }],
            [{ userId: "u1", challengeToken: "c", totpCode: "123456", backupCode: "ABC" }],
        ])("rejects incomplete or ambiguous input %j with 400", async (body) => {
            const res = await request(app).post("/users/verify-mfa").send(body);
            expect(res.status).toBe(400);
            expect(res.body.error).toBe("validation_error");
        });

        it("rejects an unknown challenge token and audits it", async () => {
            const res = await request(app)
                .post("/users/verify-mfa")
                .send({ userId: "u1", challengeToken: "missing", totpCode: "123456" });
            expect(res.status).toBe(401);
            expect(res.body.error).toBe("invalid_state");
            expect(auditService.logMfaChallengeInvalid).toHaveBeenCalledWith("u1", expect.any(String), undefined);
            expect(mfaService.verifyTotp).not.toHaveBeenCalled();
        });

        it("rejects a challenge token issued to a different user with the same generic error", async () => {
            seedChallenge("chal-1", "someone-else");
            const res = await request(app)
                .post("/users/verify-mfa")
                .send({ userId: "u1", challengeToken: "chal-1", totpCode: "123456" });
            expect(res.status).toBe(401);
            expect(res.body.error).toBe("invalid_state");
            expect(auditService.logMfaChallengeInvalid).toHaveBeenCalled();
            expect(store.has("mfa:pending:chal-1")).toBe(true);
        });

        it("rejects a wrong TOTP code, keeps the challenge alive and audits MFA_FAILED", async () => {
            seedChallenge();
            (mfaService.verifyTotp as any).mockResolvedValue(false);
            const res = await request(app)
                .post("/users/verify-mfa")
                .send({ userId: "u1", challengeToken: "chal-1", totpCode: "000000" });
            expect(res.status).toBe(401);
            expect(res.body.error).toBe("invalid_totp");
            expect(auditService.logMfaEvent).toHaveBeenCalledWith("u1", "MFA_FAILED", expect.any(String), undefined);
            expect(store.has("mfa:pending:chal-1")).toBe(true);
        });

        it("rejects a wrong backup code with invalid_backup_code", async () => {
            seedChallenge();
            (mfaService.verifyBackupCode as any).mockResolvedValue(false);
            const res = await request(app)
                .post("/users/verify-mfa")
                .send({ userId: "u1", challengeToken: "chal-1", backupCode: "BAD" });
            expect(res.body.error).toBe("invalid_backup_code");
            expect(mfaService.verifyBackupCode).toHaveBeenCalledWith("u1", "BAD");
            expect(mfaService.verifyTotp).not.toHaveBeenCalled();
        });

        it("on a valid TOTP: consumes the challenge, issues cookies and returns the tokens", async () => {
            seedChallenge();
            (mfaService.verifyTotp as any).mockResolvedValue(true);
            (prisma.user.findUnique as any).mockResolvedValue(USER);

            const res = await request(app)
                .post("/users/verify-mfa")
                .send({ userId: "u1", challengeToken: "chal-1", totpCode: "123456" });

            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({ accessToken: "at", refreshToken: "rt", user: { id: "u1" } });
            expect(res.body.user).not.toHaveProperty("mfaSecret");
            expect(store.has("mfa:pending:chal-1")).toBe(false);
            expect(auditService.logMfaEvent).toHaveBeenCalledWith("u1", "MFA_VERIFIED", expect.any(String), undefined);
            expect(markSecurityFeatureSatisfied).not.toHaveBeenCalled();
            const cookies = cookieMap(res);
            expect(cookies.session_token).toContain("sess-tok");
            expect(cookies.accounts_access_token).toContain("at");
        });

        it("on a valid backup code during a hosted OAuth login: marks MFA satisfied for that session", async () => {
            seedChallenge();
            (mfaService.verifyBackupCode as any).mockResolvedValue(true);
            (prisma.user.findUnique as any).mockResolvedValue(USER);

            const res = await request(app)
                .post("/users/verify-mfa")
                .send({ userId: "u1", challengeToken: "chal-1", backupCode: "GOOD", sessionId: "oauth-s" });

            expect(res.status).toBe(200);
            expect(markSecurityFeatureSatisfied).toHaveBeenCalledWith("oauth-s", "mfa");
        });

        it("returns 404 if the user disappeared between steps", async () => {
            seedChallenge();
            (mfaService.verifyTotp as any).mockResolvedValue(true);
            (prisma.user.findUnique as any).mockResolvedValue(null);
            const res = await request(app)
                .post("/users/verify-mfa")
                .send({ userId: "u1", challengeToken: "chal-1", totpCode: "123456" });
            expect(res.status).toBe(404);
            expect(sessionService.createSession).not.toHaveBeenCalled();
        });
    });

    describe("POST /users/logout", () => {
        it("requires authentication", async () => {
            const res = await request(app).post("/users/logout");
            expect(res.status).toBe(401);
        });

        it("revokes the refresh token, the session and the SSO entry, and clears all three cookies", async () => {
            (tokenService.revokeToken as any).mockResolvedValue({ userId: "u1", oauthClientId: "sys-oauth-id" });
            (ssoService.revokeAccount as any).mockResolvedValue(true);

            const res = await request(app)
                .post("/users/logout")
                .set("x-test-user-id", "u1")
                .set("Cookie", ["accounts_refresh_token=rt-1", "session_token=sess-1"]);

            expect(res.status).toBe(200);
            expect(tokenService.revokeToken).toHaveBeenCalledWith("rt-1", "REFRESH");
            expect(auditService.logTokenRevoked).toHaveBeenCalledWith(
                "u1",
                "sys-oauth-id",
                expect.any(String),
                undefined
            );
            expect(sessionService.revokeSessionByToken).toHaveBeenCalledWith("sess-1");
            expect(auditService.logSessionRevoked).toHaveBeenCalledWith("u1", "logout", expect.any(String), undefined);
            expect(ssoService.revokeAccount).toHaveBeenCalledWith(expect.anything(), "u1");
            expect(auditService.logSsoSessionRevoked).toHaveBeenCalled();
            const cookies = cookieMap(res);
            for (const name of ["accounts_access_token", "accounts_refresh_token", "session_token"]) {
                expect(cookies[name]).toMatch(/Expires=Thu, 01 Jan 1970/);
            }
        });

        it("clears admin cookies on the /internal-admin path", async () => {
            (ssoService.revokeAccount as any).mockResolvedValue(false);
            const res = await request(app)
                .post("/users/logout")
                .set("x-test-user-id", "u1")
                .set("Origin", new URL(env.ADMIN_URL).origin);
            const cookies = cookieMap(res);
            expect(cookies.admin_access_token).toMatch(/Path=\/internal-admin/);
            expect(cookies.session_token).toMatch(/Path=\//);
        });

        it("without cookies, revokes nothing token/session-wise and skips audits for unrevoked items", async () => {
            (ssoService.revokeAccount as any).mockResolvedValue(false);
            const res = await request(app).post("/users/logout").set("x-test-user-id", "u1");
            expect(res.status).toBe(200);
            expect(tokenService.revokeToken).not.toHaveBeenCalled();
            expect(sessionService.revokeSessionByToken).not.toHaveBeenCalled();
            expect(auditService.logSsoSessionRevoked).not.toHaveBeenCalled();
        });

        it("does not audit a token revocation when the refresh token was not found", async () => {
            (tokenService.revokeToken as any).mockResolvedValue(null);
            (ssoService.revokeAccount as any).mockResolvedValue(false);
            await request(app)
                .post("/users/logout")
                .set("x-test-user-id", "u1")
                .set("Cookie", "accounts_refresh_token=rt-1");
            expect(auditService.logTokenRevoked).not.toHaveBeenCalled();
        });

        it("forwards a revocation failure to the error handler", async () => {
            (tokenService.revokeToken as any).mockRejectedValue(new AppError(500, "boom", "x"));
            const res = await request(app)
                .post("/users/logout")
                .set("x-test-user-id", "u1")
                .set("Cookie", "accounts_refresh_token=rt-1");
            expect(res.status).toBe(500);
            expect(res.body.error).toBe("boom");
        });
    });

    describe.each([
        ["google", googleAuthService, "/users/auth/google"],
        ["github", githubAuthService, "/users/auth/github"],
    ] as const)("%s social login", (provider, service, base) => {
        const svc = service as any;

        it("redirects to the provider URL for the console app when ?app=console", async () => {
            svc.getAuthUrl.mockResolvedValue("https://provider.example/authorize?x=1");
            const res = await request(app).get(`${base}?app=console`);
            expect(res.status).toBe(302);
            expect(res.headers.location).toBe("https://provider.example/authorize?x=1");
            expect(svc.getAuthUrl).toHaveBeenCalledWith("console");
        });

        it("defaults any other app value to accounts", async () => {
            svc.getAuthUrl.mockResolvedValue("https://provider.example/authorize");
            await request(app).get(`${base}?app=evil`);
            expect(svc.getAuthUrl).toHaveBeenCalledWith("accounts");
        });

        it("returns the provider-not-configured error as JSON", async () => {
            svc.getAuthUrl.mockRejectedValue(new AppError(500, `${provider}_oauth_not_configured`, "x"));
            const res = await request(app).get(base);
            expect(res.status).toBe(500);
            expect(res.body.error).toBe(`${provider}_oauth_not_configured`);
        });

        it("redirects to the login page with _auth_cancelled when the provider returns an error", async () => {
            svc.consumeState.mockResolvedValue({ app: "console", codeVerifier: "v" });
            const res = await request(app).get(`${base}/callback?state=s1&error=access_denied`);
            expect(res.status).toBe(302);
            expect(res.headers.location).toBe(`${env.CONSOLE_URL}/auth/login?error=${provider}_auth_cancelled`);
            expect(svc.consumeState).toHaveBeenCalledWith("s1");
            expect(svc.exchangeCode).not.toHaveBeenCalled();
        });

        it("redirects with _auth_failed when the state is invalid or expired", async () => {
            svc.consumeState.mockRejectedValue(new AppError(400, "invalid_state", "x"));
            const spy = vi.spyOn(console, "error").mockImplementation(() => {});
            const res = await request(app).get(`${base}/callback?state=forged&code=c1`);
            spy.mockRestore();
            expect(res.status).toBe(302);
            expect(res.headers.location).toBe(`${env.ACCOUNTS_URL}/auth/login?error=${provider}_auth_failed`);
            expect(svc.exchangeCode).not.toHaveBeenCalled();
        });

        it("refuses a callback with a code but no state (login CSRF), without exchanging the code", async () => {
            const res = await request(app).get(`${base}/callback?code=attacker-code`);
            expect(res.status).toBe(302);
            expect(res.headers.location).toBe(`${env.ACCOUNTS_URL}/auth/login?error=${provider}_auth_failed`);
            expect(svc.consumeState).not.toHaveBeenCalled();
            expect(svc.exchangeCode).not.toHaveBeenCalled();
            expect(res.headers["set-cookie"]).toBeUndefined();
        });

        it("redirects a deactivated account back to login without a session", async () => {
            svc.consumeState.mockResolvedValue({ app: "accounts", codeVerifier: "v" });
            svc.exchangeCode.mockResolvedValue(
                provider === "google" ? { sub: "g" } : { profile: { id: 1 }, email: "a@b.c" }
            );
            svc.findOrCreateUser.mockResolvedValue({ ...USER, isActive: false });
            const res = await request(app).get(`${base}/callback?state=s1&code=c1`);
            expect(res.headers.location).toBe(`${env.ACCOUNTS_URL}/auth/login?error=account_deactivated`);
            expect(sessionService.createSession).not.toHaveBeenCalled();
        });

        it("on success: exchanges the code with the stored PKCE verifier, sets console cookies and redirects to the dashboard", async () => {
            svc.consumeState.mockResolvedValue({ app: "console", codeVerifier: "verifier-1" });
            const exchanged = provider === "google" ? { sub: "g" } : { profile: { id: 1 }, email: "a@b.c" };
            svc.exchangeCode.mockResolvedValue(exchanged);
            svc.findOrCreateUser.mockResolvedValue(USER);

            const res = await request(app).get(`${base}/callback?state=s1&code=c1`);

            expect(res.status).toBe(302);
            expect(res.headers.location).toBe(`${env.CONSOLE_URL}/overview`);
            expect(svc.exchangeCode).toHaveBeenCalledWith("c1", "verifier-1");
            if (provider === "google") expect(svc.findOrCreateUser).toHaveBeenCalledWith(exchanged);
            else expect(svc.findOrCreateUser).toHaveBeenCalledWith({ id: 1 }, "a@b.c");
            const cookies = cookieMap(res);
            expect(cookies.session_token).toContain("sess-tok");
            expect(cookies.console_access_token).toContain("at");
            expect(cookies.console_refresh_token).toContain("rt");
            expect(auditService.logLogin).toHaveBeenCalledWith("u1", expect.any(String), undefined);
        });

        it("accounts-app success redirects to /dashboard with accounts cookies", async () => {
            svc.consumeState.mockResolvedValue({ app: "accounts", codeVerifier: "v" });
            svc.exchangeCode.mockResolvedValue(
                provider === "google" ? { sub: "g" } : { profile: { id: 1 }, email: "a@b.c" }
            );
            svc.findOrCreateUser.mockResolvedValue(USER);
            const res = await request(app).get(`${base}/callback?state=s1&code=c1`);
            expect(res.headers.location).toBe(`${env.ACCOUNTS_URL}/dashboard`);
            expect(cookieMap(res).accounts_access_token).toContain("at");
        });

        it("non-AppError failures go to the error middleware (500), not a redirect", async () => {
            svc.consumeState.mockResolvedValue({ app: "accounts", codeVerifier: "v" });
            svc.exchangeCode.mockRejectedValue(new Error("network"));
            const spy = vi.spyOn(console, "error").mockImplementation(() => {});
            const res = await request(app).get(`${base}/callback?state=s1&code=c1`);
            spy.mockRestore();
            expect(res.status).toBe(500);
            expect(res.body.error).toBe("internal_server_error");
        });
    });
});
