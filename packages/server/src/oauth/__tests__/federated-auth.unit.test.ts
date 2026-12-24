import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../../lib/redis.js", () => ({
    redis: { get: vi.fn(), setex: vi.fn(), del: vi.fn() },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        oAuthClient: { findUnique: vi.fn() },
        applicationOAuthProvider: { findUnique: vi.fn() },
        ssoSession: { upsert: vi.fn() },
    },
}));

vi.mock("../../users/google-auth.service.js", () => ({
    googleAuthService: { buildAuthUrl: vi.fn(), exchangeCodeWithCredentials: vi.fn(), findOrCreateUser: vi.fn() },
}));

vi.mock("../../users/github-auth.service.js", () => ({
    githubAuthService: { buildAuthUrl: vi.fn(), exchangeCodeWithCredentials: vi.fn(), findOrCreateUser: vi.fn() },
}));

vi.mock("../services/consent-flow.service.js", () => ({
    consentFlowService: { continueAuthorization: vi.fn() },
}));

vi.mock("../../session/session.service.js", () => ({
    sessionService: { createSession: vi.fn() },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: { IssueDirectLoginTokenSet: vi.fn() },
}));

vi.mock("../../clients/system-client.service.js", () => ({
    systemClientService: { getGlobalSystemClient: vi.fn() },
}));

import { federatedIdentityService } from "../services/federated-identity.service.js";
import { federatedAuthController } from "../controllers/federated-auth.controller.js";
import { googleAuthService } from "../../users/google-auth.service.js";
import { githubAuthService } from "../../users/github-auth.service.js";
import { consentFlowService } from "../services/consent-flow.service.js";
import { sessionService } from "../../session/session.service.js";
import { tokenService } from "../../token/index.js";
import { systemClientService } from "../../clients/system-client.service.js";
import { encryptionService } from "../../lib/encryption.service.js";
import { SSO_COOKIE_NAME } from "../../sso/sso.service.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { env } from "../../lib/env.js";

const p = prisma as any;
const r = redis as any;
const SESSION = {
    clientId: "row-1",
    applicationId: "app-1",
    redirectUri: "https://rp/cb",
    state: "st",
    codeChallenge: "c",
    codeChallengeMethod: "S256",
    scope: "openid",
    nonce: "n",
};
const USER = { id: "u1", email: "u1@x.io", role: "USER" };

function packed(secret: string) {
    const { encrypted, iv, authTag } = encryptionService.encrypt(secret);
    return `${iv}:${authTag}:${encrypted}`;
}

// Simulated Redis contents keyed by exact key.
let store: Record<string, string>;
function useStore(initial: Record<string, string>) {
    store = { ...initial };
    r.get.mockImplementation((k: string) => Promise.resolve(store[k] ?? null));
    r.setex.mockImplementation((k: string, _t: number, v: string) => {
        store[k] = v;
        return Promise.resolve("OK");
    });
    r.del.mockImplementation((k: string) => {
        delete store[k];
        return Promise.resolve(1);
    });
}

function configured(provider = "google") {
    p.oAuthClient.findUnique.mockResolvedValue({ id: "row-1", applicationId: "app-1" });
    p.applicationOAuthProvider.findUnique.mockResolvedValue({
        provider,
        providerClientId: `${provider}-client-id`,
        providerClientSecretEnc: packed(`${provider}-secret`),
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    useStore({ "oauth:session:s1": JSON.stringify(SESSION) });
    (googleAuthService.buildAuthUrl as any).mockReturnValue("https://accounts.google.com/o/oauth2/auth?x");
    (githubAuthService.buildAuthUrl as any).mockReturnValue("https://github.com/login/oauth/authorize?x");
});
afterEach(() => vi.unstubAllEnvs());

describe("federatedIdentityService.buildStartUrl", () => {
    it("rejects unsupported providers before touching the session", async () => {
        await expect(federatedIdentityService.buildStartUrl("facebook", "s1")).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_provider",
        });
        expect(r.get).not.toHaveBeenCalled();
    });

    it("fails fast for an expired OAuth session", async () => {
        await expect(federatedIdentityService.buildStartUrl("google", "gone")).rejects.toMatchObject({
            code: "invalid_request",
        });
    });

    it("fails when the session's OAuth client no longer exists", async () => {
        p.oAuthClient.findUnique.mockResolvedValue(null);
        await expect(federatedIdentityService.buildStartUrl("google", "s1")).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_request",
        });
    });

    it("fails when the application has not configured that provider", async () => {
        p.oAuthClient.findUnique.mockResolvedValue({ id: "row-1", applicationId: "app-1" });
        p.applicationOAuthProvider.findUnique.mockResolvedValue(null);
        await expect(federatedIdentityService.buildStartUrl("google", "s1")).rejects.toMatchObject({
            statusCode: 400,
            code: "oauth_provider_not_configured",
        });
        expect(p.applicationOAuthProvider.findUnique).toHaveBeenCalledWith({
            where: { applicationId_provider: { applicationId: "app-1", provider: "google" } },
        });
    });

    it("stores an opaque one-time state (not the session id) for 10 minutes and builds the Google URL with the app's own client id", async () => {
        configured("google");
        const url = await federatedIdentityService.buildStartUrl("google", "s1");

        expect(url).toBe("https://accounts.google.com/o/oauth2/auth?x");
        const { clientId, redirectUri, state } = (googleAuthService.buildAuthUrl as any).mock.calls[0][0];
        expect(clientId).toBe("google-client-id");
        expect(redirectUri).toBe(`${env.AUTH_SERVER_URL}/oauth/providers/google/callback`);
        expect(state).toMatch(/^[0-9a-f]{48}$/);
        expect(state).not.toContain("s1");
        expect(r.setex).toHaveBeenCalledWith(
            `federated:state:${state}`,
            600,
            JSON.stringify({ sessionId: "s1", provider: "google" })
        );
    });

    it("builds the GitHub URL for github", async () => {
        configured("github");
        expect(await federatedIdentityService.buildStartUrl("github", "s1")).toBe(
            "https://github.com/login/oauth/authorize?x"
        );
        expect((githubAuthService.buildAuthUrl as any).mock.calls[0][0].clientId).toBe("github-client-id");
        expect(googleAuthService.buildAuthUrl).not.toHaveBeenCalled();
    });
});

describe("federatedIdentityService.completeCallback", () => {
    it("rejects unsupported providers", async () => {
        await expect(federatedIdentityService.completeCallback("twitter", "code", "st")).rejects.toMatchObject({
            code: "invalid_provider",
        });
    });

    it("rejects an unknown or already-used state", async () => {
        await expect(federatedIdentityService.completeCallback("google", "code", "nope")).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_state",
        });
    });

    it("consumes the state even when it was issued for a different provider, and rejects the mismatch", async () => {
        useStore({
            "federated:state:st": JSON.stringify({ sessionId: "s1", provider: "google" }),
            "oauth:session:s1": JSON.stringify(SESSION),
        });
        await expect(federatedIdentityService.completeCallback("github", "code", "st")).rejects.toMatchObject({
            code: "invalid_state",
            message: "Provider mismatch for this sign-in session",
        });
        expect(store["federated:state:st"]).toBeUndefined();
    });

    it("state is single-use: a replayed callback is rejected", async () => {
        configured("google");
        useStore({
            "federated:state:st": JSON.stringify({ sessionId: "s1", provider: "google" }),
            "oauth:session:s1": JSON.stringify(SESSION),
        });
        (googleAuthService.exchangeCodeWithCredentials as any).mockResolvedValue({ sub: "g1" });
        (googleAuthService.findOrCreateUser as any).mockResolvedValue(USER);

        await federatedIdentityService.completeCallback("google", "code", "st");
        await expect(federatedIdentityService.completeCallback("google", "code", "st")).rejects.toMatchObject({
            code: "invalid_state",
        });
    });

    it("rejects when credentials were removed between start and callback", async () => {
        useStore({
            "federated:state:st": JSON.stringify({ sessionId: "s1", provider: "google" }),
            "oauth:session:s1": JSON.stringify(SESSION),
        });
        p.oAuthClient.findUnique.mockResolvedValue({ id: "row-1", applicationId: "app-1" });
        p.applicationOAuthProvider.findUnique.mockResolvedValue(null);
        await expect(federatedIdentityService.completeCallback("google", "code", "st")).rejects.toMatchObject({
            code: "oauth_provider_not_configured",
        });
    });

    it("exchanges the Google code with the app's decrypted credentials and resolves the user", async () => {
        configured("google");
        useStore({
            "federated:state:st": JSON.stringify({ sessionId: "s1", provider: "google" }),
            "oauth:session:s1": JSON.stringify(SESSION),
        });
        (googleAuthService.exchangeCodeWithCredentials as any).mockResolvedValue({ sub: "g1", email: "u1@x.io" });
        (googleAuthService.findOrCreateUser as any).mockResolvedValue(USER);

        const out = await federatedIdentityService.completeCallback("google", "the-code", "st");

        expect(googleAuthService.exchangeCodeWithCredentials).toHaveBeenCalledWith({
            clientId: "google-client-id",
            clientSecret: "google-secret",
            redirectUri: `${env.AUTH_SERVER_URL}/oauth/providers/google/callback`,
            code: "the-code",
        });
        expect(googleAuthService.findOrCreateUser).toHaveBeenCalledWith({ sub: "g1", email: "u1@x.io" });
        expect(out).toEqual({ user: USER, sessionId: "s1" });
    });

    it("exchanges the GitHub code and passes the verified email through", async () => {
        configured("github");
        useStore({
            "federated:state:st": JSON.stringify({ sessionId: "s1", provider: "github" }),
            "oauth:session:s1": JSON.stringify(SESSION),
        });
        (githubAuthService.exchangeCodeWithCredentials as any).mockResolvedValue({
            profile: { id: 7 },
            email: "u1@x.io",
        });
        (githubAuthService.findOrCreateUser as any).mockResolvedValue(USER);

        const out = await federatedIdentityService.completeCallback("github", "gh-code", "st");

        expect((githubAuthService.exchangeCodeWithCredentials as any).mock.calls[0][0]).toMatchObject({
            clientId: "github-client-id",
            clientSecret: "github-secret",
            code: "gh-code",
        });
        expect(githubAuthService.findOrCreateUser).toHaveBeenCalledWith({ id: 7 }, "u1@x.io");
        expect(out.user).toBe(USER);
    });
});

function rr(extra: Record<string, unknown> = {}) {
    const req: any = {
        params: { provider: "google" },
        query: {},
        cookies: {},
        headers: {},
        ip: "203.0.113.5",
        get: () => "ua",
        ...extra,
    };
    const res: any = { redirect: vi.fn(), cookie: vi.fn(), send: vi.fn() };
    res.status = vi.fn(() => res);
    res.type = vi.fn(() => res);
    return { req, res, next: vi.fn() };
}

describe("federatedAuthController.start", () => {
    it("renders an error page when session_id is missing", async () => {
        const { req, res, next } = rr();
        await federatedAuthController.start(req, res, next);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.send.mock.calls[0][0]).toContain("session_id is required");
        expect(res.redirect).not.toHaveBeenCalled();
    });

    it("redirects to the provider", async () => {
        configured("google");
        const { req, res, next } = rr({ query: { session_id: "s1" } });
        await federatedAuthController.start(req, res, next);
        expect(res.redirect).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/auth?x");
    });

    it("forwards non-AppError failures to next", async () => {
        r.get.mockRejectedValue(new Error("redis down"));
        const { req, res, next } = rr({ query: { session_id: "s1" } });
        await federatedAuthController.start(req, res, next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: "redis down" }));
    });
});

describe("federatedAuthController.callback", () => {
    function primeSuccess() {
        configured("google");
        useStore({
            "federated:state:st": JSON.stringify({ sessionId: "s1", provider: "google" }),
            "oauth:session:s1": JSON.stringify(SESSION),
        });
        (googleAuthService.exchangeCodeWithCredentials as any).mockResolvedValue({ sub: "g1" });
        (googleAuthService.findOrCreateUser as any).mockResolvedValue(USER);
        (systemClientService.getGlobalSystemClient as any).mockResolvedValue({ id: "sys-row", clientId: "sys-public" });
        (sessionService.createSession as any).mockResolvedValue("sess-raw");
        (tokenService.IssueDirectLoginTokenSet as any).mockResolvedValue({ accessToken: "AT", refreshToken: "RT" });
        (consentFlowService.continueAuthorization as any).mockResolvedValue({ redirect: "https://oauth/consent?x" });
    }

    it("requires state", async () => {
        const { req, res, next } = rr({ query: { code: "c" } });
        await federatedAuthController.callback(req, res, next);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.send.mock.calls[0][0]).toContain("state is required");
    });

    it("shows the provider's denial (escaped) as a 401 error page", async () => {
        const { req, res, next } = rr({ query: { state: "st", error: "access_denied<x>" } });
        await federatedAuthController.callback(req, res, next);
        expect(res.status).toHaveBeenCalledWith(401);
        const html = res.send.mock.calls[0][0];
        expect(html).toContain("access_denied&lt;x&gt;");
        expect(html).toContain("google sign-in was cancelled or denied");
    });

    it("uses the provider's error_description when given", async () => {
        const { req, res, next } = rr({
            query: { state: "st", error: "access_denied", error_description: "User said no" },
        });
        await federatedAuthController.callback(req, res, next);
        expect(res.send.mock.calls[0][0]).toContain("User said no");
    });

    it("requires code", async () => {
        const { req, res, next } = rr({ query: { state: "st" } });
        await federatedAuthController.callback(req, res, next);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.send.mock.calls[0][0]).toContain("code is required");
    });

    it("on success records SSO, sets oauth-app session/token cookies and continues the authorization", async () => {
        primeSuccess();
        const { req, res, next } = rr({ query: { state: "st", code: "c" } });
        await federatedAuthController.callback(req, res, next);

        expect(next).not.toHaveBeenCalled();
        expect(p.ssoSession.upsert.mock.calls[0][0].create.userId).toBe("u1");
        expect(res.cookie).toHaveBeenCalledWith(SSO_COOKIE_NAME, expect.any(String), expect.any(Object));
        expect(sessionService.createSession).toHaveBeenCalledWith("u1", "ua", "203.0.113.5");
        expect(tokenService.IssueDirectLoginTokenSet).toHaveBeenCalledWith({
            userId: "u1",
            oauthClientId: "sys-row",
            publicClientId: "sys-public",
            role: "USER",
            email: "u1@x.io",
        });
        expect(res.cookie).toHaveBeenCalledWith("session_token", "sess-raw", {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            maxAge: 7 * 24 * 3600 * 1000,
        });
        expect(res.cookie).toHaveBeenCalledWith("oauth_access_token", "AT", {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            path: "/",
            maxAge: 15 * 60 * 1000,
        });
        expect(res.cookie).toHaveBeenCalledWith("oauth_refresh_token", "RT", {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            path: "/",
            maxAge: 7 * 24 * 3600 * 1000,
        });
        expect(consentFlowService.continueAuthorization).toHaveBeenCalledWith({
            sessionId: "s1",
            oauthSession: SESSION,
            userId: "u1",
            ip: "203.0.113.5",
            userAgent: "ua",
        });
        expect(res.redirect).toHaveBeenCalledWith("https://oauth/consent?x");
    });

    it("uses oauth-app cookie names even when the request's origin is another first-party app", async () => {
        primeSuccess();
        const { req, res, next } = rr({
            query: { state: "st", code: "c" },
            headers: { origin: new URL(env.CONSOLE_URL).origin },
        });
        await federatedAuthController.callback(req, res, next);
        const names = res.cookie.mock.calls.map((c: any[]) => c[0]);
        expect(names).toContain("oauth_access_token");
        expect(names).not.toContain("console_access_token");
    });

    it("sets Secure + SameSite=None cookies in production", async () => {
        vi.stubEnv("NODE_ENV", "production");
        primeSuccess();
        const { req, res, next } = rr({ query: { state: "st", code: "c" } });
        await federatedAuthController.callback(req, res, next);
        for (const name of ["session_token", "oauth_access_token", "oauth_refresh_token"]) {
            const call = res.cookie.mock.calls.find((c: any[]) => c[0] === name);
            expect(call[2]).toMatchObject({ secure: true, sameSite: "none", httpOnly: true });
        }
    });

    it("forwards non-AppError failures to next", async () => {
        primeSuccess();
        (sessionService.createSession as any).mockRejectedValue(new Error("db"));
        const { req, res, next } = rr({ query: { state: "st", code: "c" } });
        await federatedAuthController.callback(req, res, next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: "db" }));
        expect(res.redirect).not.toHaveBeenCalled();
    });
});
