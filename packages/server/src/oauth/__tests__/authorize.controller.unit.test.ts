import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The validator itself is covered separately; here it is the boundary that hands the
// controller an already-validated request.
vi.mock("../validators/authorize.validator.js", () => ({
    authorizeValidator: { validate: vi.fn() },
}));

vi.mock("../services/consent-flow.service.js", () => ({
    consentFlowService: { continueAuthorization: vi.fn() },
}));

vi.mock("../../lib/redis.js", () => ({
    redis: { get: vi.fn(), setex: vi.fn(), del: vi.fn() },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        userConsent: { upsert: vi.fn() },
        authorizationCode: { create: vi.fn() },
        ssoSession: { findMany: vi.fn(), upsert: vi.fn() },
        applicationOAuthProvider: { findMany: vi.fn() },
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logConsentGranted: vi.fn(), logAuthCodeGenerated: vi.fn() },
}));

vi.mock("../../webhooks/webhooks.service.js", () => ({
    webhookService: { deliverEventForApplication: vi.fn() },
}));

import crypto from "crypto";
import { authorizeController } from "../controllers/authorize.controller.js";
import { authorizeValidator } from "../validators/authorize.validator.js";
import { consentFlowService } from "../services/consent-flow.service.js";
import { AppError } from "../../middleware/error.middleware.js";
import { SSO_COOKIE_NAME } from "../../sso/sso.service.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { auditService } from "../../audit/audit.service.js";
import { webhookService } from "../../webhooks/webhooks.service.js";
import { env } from "../../lib/env.js";

const p = prisma as any;
const r = redis as any;
const NOW = new Date("2026-06-01T00:00:00Z");
const sha = (v: string) => crypto.createHash("sha256").update(v).digest("hex");

function validated(appOverrides: Record<string, unknown> = {}) {
    return {
        client: {
            id: "row-1",
            applicationId: "app-1",
            application: {
                name: "Acme",
                signInMethods: "email google github",
                appearance: "dark",
                logoUri: "https://acme/logo.png",
                ...appOverrides,
            },
        },
        redirect_uri: "https://rp.example.com/cb",
        state: "st-1",
        code_challenge: "chal",
        code_challenge_method: "S256",
        scope: "openid email",
        nonce: "n-1",
    };
}

function rr(extra: Record<string, unknown> = {}) {
    const req: any = {
        query: {},
        body: {},
        cookies: {},
        user: { id: "u1" },
        ip: "203.0.113.6",
        get: () => "ua",
        ...extra,
    };
    const res: any = { json: vi.fn(), redirect: vi.fn(), cookie: vi.fn(), send: vi.fn() };
    res.status = vi.fn(() => res);
    res.type = vi.fn(() => res);
    return { req, res, next: vi.fn() };
}

const SESSION = {
    clientId: "row-1",
    applicationId: "app-1",
    redirectUri: "https://rp.example.com/cb?existing=1",
    state: "st-1",
    codeChallenge: "chal",
    codeChallengeMethod: "S256",
    scope: "openid email",
    nonce: "n-1",
};

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    p.applicationOAuthProvider.findMany.mockResolvedValue([{ provider: "google", providerClientId: "g" }]);
    p.ssoSession.findMany.mockResolvedValue([]);
});
afterEach(() => vi.useRealTimers());

describe("authorizeController.authorize", () => {
    it("stores the validated request as a 10-minute OAuth session and redirects to the hosted login page", async () => {
        (authorizeValidator.validate as any).mockResolvedValue(validated());
        const { req, res, next } = rr({ query: { client_id: "public-1" } });

        await authorizeController.authorize(req, res, next);

        expect(next).not.toHaveBeenCalled();
        expect(authorizeValidator.validate).toHaveBeenCalledWith({ client_id: "public-1" });
        const [key, ttl, json] = r.setex.mock.calls[0];
        const sessionId = key.replace("oauth:session:", "");
        expect(sessionId).toMatch(/^[0-9a-f-]{36}$/);
        expect(ttl).toBe(600);
        expect(JSON.parse(json)).toEqual({
            clientId: "row-1",
            applicationId: "app-1",
            redirectUri: "https://rp.example.com/cb",
            state: "st-1",
            codeChallenge: "chal",
            codeChallengeMethod: "S256",
            scope: "openid email",
            nonce: "n-1",
        });

        const url = new URL(res.redirect.mock.calls[0][0]);
        expect(`${url.origin}${url.pathname}`).toBe(`${new URL(env.OAUTH_URL).origin}/login`);
        expect(Object.fromEntries(url.searchParams)).toEqual({
            session_id: sessionId,
            client_name: "Acme",
            scope: "openid email",
            // github is a sign-in method but has no configured credentials, so it is hidden
            sign_in_methods: "email google",
            appearance: "dark",
            logo_uri: "https://acme/logo.png",
        });
        expect(p.applicationOAuthProvider.findMany).toHaveBeenCalledWith({ where: { applicationId: "app-1" } });
    });

    it("omits logo_uri when the application has no logo", async () => {
        (authorizeValidator.validate as any).mockResolvedValue(validated({ logoUri: null }));
        const { req, res, next } = rr();
        await authorizeController.authorize(req, res, next);
        expect(new URL(res.redirect.mock.calls[0][0]).searchParams.has("logo_uri")).toBe(false);
    });

    it("sends a browser with recognized SSO accounts to the account picker instead of the login form", async () => {
        (authorizeValidator.validate as any).mockResolvedValue(validated());
        p.ssoSession.findMany.mockResolvedValue([
            {
                userId: "u1",
                lastUsedAt: NOW,
                user: { email: "a@x.io", givenName: null, familyName: null, picture: null },
            },
        ]);
        const { req, res, next } = rr({ cookies: { [SSO_COOKIE_NAME]: "browser-raw" } });

        await authorizeController.authorize(req, res, next);

        expect(p.ssoSession.findMany.mock.calls[0][0].where.browserToken).toBe(sha("browser-raw"));
        const url = new URL(res.redirect.mock.calls[0][0]);
        expect(url.pathname).toBe("/choose-account");
        expect(url.searchParams.get("sign_in_methods")).toBe("email google");
        expect(url.searchParams.get("logo_uri")).toBe("https://acme/logo.png");
        expect(url.searchParams.get("session_id")).toBeTruthy();
    });

    it("account picker omits logo_uri when the application has no logo", async () => {
        (authorizeValidator.validate as any).mockResolvedValue(validated({ logoUri: null }));
        p.ssoSession.findMany.mockResolvedValue([{ userId: "u1", lastUsedAt: NOW, user: { email: "a@x.io" } }]);
        const { req, res, next } = rr({ cookies: { [SSO_COOKIE_NAME]: "browser-raw" } });
        await authorizeController.authorize(req, res, next);
        const url = new URL(res.redirect.mock.calls[0][0]);
        expect(url.pathname).toBe("/choose-account");
        expect(url.searchParams.has("logo_uri")).toBe(false);
    });

    it("renders an HTML error page (not JSON, no redirect) when validation fails", async () => {
        (authorizeValidator.validate as any).mockRejectedValue(
            new AppError(401, "invalid_client", "Client not found or inactive")
        );
        const { req, res, next } = rr();
        await authorizeController.authorize(req, res, next);
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.type).toHaveBeenCalledWith("html");
        expect(res.send.mock.calls[0][0]).toContain("Client not found or inactive");
        expect(res.redirect).not.toHaveBeenCalled();
        expect(r.setex).not.toHaveBeenCalled();
        expect(next).not.toHaveBeenCalled();
    });

    it("passes non-AppError failures to the error middleware", async () => {
        (authorizeValidator.validate as any).mockResolvedValue(validated());
        r.setex.mockRejectedValueOnce(new Error("redis down"));
        const { req, res, next } = rr();
        await authorizeController.authorize(req, res, next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: "redis down" }));
        expect(res.send).not.toHaveBeenCalled();
    });
});

describe("authorizeController.callback", () => {
    it("requires session_id", async () => {
        const { req, res, next } = rr({ body: {} });
        await authorizeController.callback(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, code: "invalid_request" });
    });

    it("rejects an expired OAuth session before recognizing the browser", async () => {
        r.get.mockResolvedValue(null);
        const { req, res, next } = rr({ body: { session_id: "s1" } });
        await authorizeController.callback(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, code: "invalid_request" });
        expect(p.ssoSession.upsert).not.toHaveBeenCalled();
    });

    it("continues as the authenticated user (never a body-supplied user id) and records the SSO login", async () => {
        r.get.mockResolvedValue(JSON.stringify(SESSION));
        (consentFlowService.continueAuthorization as any).mockResolvedValue({ redirect: "https://next" });
        const { req, res, next } = rr({ body: { session_id: "s1", user_id: "victim" } });

        await authorizeController.callback(req, res, next);

        expect(r.get).toHaveBeenCalledWith("oauth:session:s1");
        expect(p.ssoSession.upsert.mock.calls[0][0].create.userId).toBe("u1");
        expect(res.cookie).toHaveBeenCalledWith(
            SSO_COOKIE_NAME,
            expect.any(String),
            expect.objectContaining({ httpOnly: true })
        );
        expect(consentFlowService.continueAuthorization).toHaveBeenCalledWith({
            sessionId: "s1",
            oauthSession: SESSION,
            userId: "u1",
            ip: "203.0.113.6",
            userAgent: "ua",
        });
        expect(res.json).toHaveBeenCalledWith({ redirect: "https://next" });
    });
});

describe("authorizeController.consent", () => {
    it("requires session_id and approved_scopes", async () => {
        const { req, res, next } = rr({ body: { session_id: "s1" } });
        await authorizeController.consent(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, code: "invalid_request" });
        expect(p.userConsent.upsert).not.toHaveBeenCalled();
    });

    it("records per-application consent for the authenticated user, issues a hashed code and redirects with code + state", async () => {
        r.get.mockResolvedValue(JSON.stringify(SESSION));
        const { req, res, next } = rr({ body: { session_id: "s1", approved_scopes: "openid email" } });

        await authorizeController.consent(req, res, next);

        expect(next).not.toHaveBeenCalled();
        expect(p.userConsent.upsert).toHaveBeenCalledWith({
            where: { userId_applicationId: { userId: "u1", applicationId: "app-1" } },
            update: { scopes: "openid email", isActive: true, updatedAt: NOW },
            create: { userId: "u1", applicationId: "app-1", scopes: "openid email", isActive: true },
        });
        expect(auditService.logConsentGranted).toHaveBeenCalledWith(
            "u1",
            "app-1",
            "openid email",
            "203.0.113.6",
            "ua",
            "s1"
        );
        expect(webhookService.deliverEventForApplication).toHaveBeenCalledWith("consent.granted", "app-1", {
            clientId: "row-1",
            userId: "u1",
            scopes: "openid email",
        });

        const url = new URL(res.json.mock.calls[0][0].redirect);
        const code = url.searchParams.get("code")!;
        expect(url.searchParams.get("existing")).toBe("1");
        expect(url.searchParams.get("state")).toBe("st-1");
        const { data } = p.authorizationCode.create.mock.calls[0][0];
        expect(data).toMatchObject({
            codeHash: sha(code),
            oauthClientId: "row-1",
            userId: "u1",
            scope: "openid email",
            nonce: "n-1",
            correlationId: "s1",
        });
        expect(auditService.logAuthCodeGenerated).toHaveBeenCalledWith("u1", "row-1", "203.0.113.6", "ua", "s1");
        expect(r.del).toHaveBeenCalledWith("oauth:session:s1");
    });

    it("never grants a scope the app did not request, even if the caller posts it", async () => {
        r.get.mockResolvedValue(JSON.stringify({ ...SESSION, scope: "openid email" }));
        const { req, res, next } = rr({
            body: { session_id: "s1", approved_scopes: "openid email offline_access write" },
        });

        await authorizeController.consent(req, res, next);

        expect(next).not.toHaveBeenCalled();
        expect(p.userConsent.upsert).toHaveBeenCalledWith(
            expect.objectContaining({ update: expect.objectContaining({ scopes: "openid email" }) })
        );
        expect(p.authorizationCode.create.mock.calls[0][0].data.scope).toBe("openid email");
    });

    it("rejects an approval containing no requested scope, issuing no code", async () => {
        r.get.mockResolvedValue(JSON.stringify({ ...SESSION, scope: "openid email" }));
        const { req, res, next } = rr({ body: { session_id: "s1", approved_scopes: "write" } });

        await authorizeController.consent(req, res, next);

        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, code: "invalid_request" });
        expect(p.userConsent.upsert).not.toHaveBeenCalled();
        expect(p.authorizationCode.create).not.toHaveBeenCalled();
    });
});

describe("authorizeController.deny", () => {
    it("requires session_id", async () => {
        const { req, res, next } = rr({ body: {} });
        await authorizeController.deny(req, res, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, code: "invalid_request" });
    });

    it("redirects back with access_denied and state, and ends the OAuth session", async () => {
        r.get.mockResolvedValue(JSON.stringify(SESSION));
        const { req, res, next } = rr({ body: { session_id: "s1" } });
        await authorizeController.deny(req, res, next);

        const url = new URL(res.json.mock.calls[0][0].redirect);
        expect(url.searchParams.get("error")).toBe("access_denied");
        expect(url.searchParams.get("error_description")).toBe("The user denied the request");
        expect(url.searchParams.get("state")).toBe("st-1");
        expect(url.searchParams.has("code")).toBe(false);
        expect(r.del).toHaveBeenCalledWith("oauth:session:s1");
    });

    it("omits state when the session has none", async () => {
        r.get.mockResolvedValue(JSON.stringify({ ...SESSION, state: "" }));
        const { req, res, next } = rr({ body: { session_id: "s1" } });
        await authorizeController.deny(req, res, next);
        expect(new URL(res.json.mock.calls[0][0].redirect).searchParams.has("state")).toBe(false);
    });
});
