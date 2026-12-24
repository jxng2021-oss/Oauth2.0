import { describe, it, expect, vi, beforeEach } from "vitest";
import express, { json } from "express";
import request from "supertest";

// Rate limiters are replaced by markers that record which tier each route was given.
vi.mock("../../middleware/rate-limit.middleware.js", () => {
    const tag = (scope: string) => (type: string) => (req: any, _res: any, next: any) => {
        req.limits = [...(req.limits ?? []), `${scope}:${type}`];
        next();
    };
    return { rateLimitByIp: tag("ip"), rateLimitByUser: tag("user") };
});

// The real Bearer/cookie authenticate middleware runs; only token verification is stubbed.
vi.mock("../../token/index.js", async () => {
    const { AppError } = await import("../../middleware/error.middleware.js");
    return {
        tokenService: {
            verifyAccessToken: vi.fn(async (token: string) => {
                if (token !== "good-token") throw new AppError(401, "invalid_token", "bad token");
                return { sub: "u1", clientId: "public-1", scope: "openid", role: "USER" };
            }),
        },
    };
});

// Every handler just echoes what reached it, so these tests observe routing + middleware only.
function echo(name: string) {
    return (req: any, res: any) =>
        res.json({
            handler: name,
            body: req.body ?? null,
            user: req.user ?? null,
            limits: req.limits ?? [],
            params: req.params,
        });
}
function controller(name: string, methods: string[]) {
    return Object.fromEntries(methods.map((m) => [m, echo(`${name}.${m}`)]));
}

vi.mock("../controllers/authorize.controller.js", () => ({
    authorizeController: controller("authorize", ["authorize", "callback", "consent", "deny"]),
}));
vi.mock("../controllers/token.controller.js", () => ({ tokenController: controller("token", ["issueToken"]) }));
vi.mock("../controllers/userinfo.controller.js", () => ({
    userinfoController: controller("userinfo", ["getUserInfo"]),
}));
vi.mock("../controllers/effective-access.controller.js", () => ({
    effectiveAccessController: controller("effective", ["getEffectiveAccess"]),
}));
vi.mock("../controllers/revoke.controller.js", () => ({ revokeController: controller("revoke", ["revoke"]) }));
vi.mock("../controllers/federated-auth.controller.js", () => ({
    federatedAuthController: controller("federated", ["start", "callback"]),
}));
vi.mock("../controllers/security-step.controller.js", () => ({
    securityStepController: controller("step", [
        "startMfaEnrollment",
        "confirmMfaEnrollment",
        "verifyMfa",
        "startPasskeyEnrollment",
        "confirmPasskeyEnrollment",
        "startPasskeyVerification",
        "confirmPasskeyVerification",
        "skip",
    ]),
}));
vi.mock("../../sso/sso.controller.js", () => ({ ssoController: controller("sso", ["listAccounts", "selectAccount"]) }));
vi.mock("../../users/profile.controller.js", () => ({
    profileController: controller("profile", ["setupMfa", "enableMfa", "disableMfa"]),
}));
vi.mock("../../passkeys/passkey.controller.js", () => ({
    passkeyController: controller("passkey", ["list", "registerOptions", "registerVerify", "remove"]),
}));
vi.mock("../../security/security-verification.controller.js", () => ({
    securityVerificationController: controller("secver", ["request", "confirm"]),
}));

import { oauthRoutes } from "../oauth.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";

function app() {
    const a = express();
    a.use((req: any, _res, next) => {
        req.cookies = {};
        next();
    });
    a.use(json());
    a.use("/oauth", oauthRoutes);
    a.use(errorMiddleware);
    return a;
}

const AUTH = { Authorization: "Bearer good-token" };

describe("oauth routes", () => {
    beforeEach(() => vi.clearAllMocks());

    it("POST /token accepts an RFC 6749 form-encoded body and is limited at the auth tier, without authentication", async () => {
        const res = await request(app())
            .post("/oauth/token")
            .type("form")
            .send({ grant_type: "authorization_code", code: "abc", client_id: "public-1" });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ handler: "token.issueToken", user: null, limits: ["ip:auth"] });
        expect(res.body.body).toEqual({ grant_type: "authorization_code", code: "abc", client_id: "public-1" });
    });

    it("POST /revoke requires a valid bearer token and accepts a form-encoded body", async () => {
        const anon = await request(app()).post("/oauth/revoke").type("form").send({ token: "t" });
        expect(anon.status).toBe(401);
        expect(anon.body.error).toBe("missing_token");

        const bad = await request(app())
            .post("/oauth/revoke")
            .set("Authorization", "Bearer forged")
            .type("form")
            .send({ token: "t" });
        expect(bad.status).toBe(401);
        expect(bad.body.error).toBe("invalid_token");
        expect(bad.body.handler).toBeUndefined();

        const ok = await request(app())
            .post("/oauth/revoke")
            .set(AUTH)
            .type("form")
            .send({ token: "t", token_type_hint: "refresh_token" });
        expect(ok.status).toBe(200);
        expect(ok.body).toMatchObject({
            handler: "revoke.revoke",
            body: { token: "t", token_type_hint: "refresh_token" },
            user: { id: "u1", clientId: "public-1" },
        });
    });

    it("does not parse form-encoded bodies on cookie-reachable state-changing routes (CSRF hardening)", async () => {
        for (const path of ["/oauth/sso/select", "/oauth/security/skip", "/oauth/security/verify/mfa"]) {
            const res = await request(app()).post(path).type("form").send({ session_id: "s1", user_id: "victim" });
            expect(res.status).toBe(200);
            expect(res.body.body ?? {}).toEqual({});
        }
    });

    it.each([
        ["post", "/oauth/callback", "authorize.callback"],
        ["post", "/oauth/consent", "authorize.consent"],
        ["post", "/oauth/deny", "authorize.deny"],
        ["get", "/oauth/userinfo", "userinfo.getUserInfo"],
        ["post", "/oauth/userinfo", "userinfo.getUserInfo"],
        ["get", "/oauth/effective-access", "effective.getEffectiveAccess"],
        ["post", "/oauth/account/mfa/setup", "profile.setupMfa"],
        ["post", "/oauth/account/mfa/disable", "profile.disableMfa"],
        ["get", "/oauth/account/passkeys", "passkey.list"],
        ["delete", "/oauth/account/passkeys/pk-1", "passkey.remove"],
        ["post", "/oauth/account/security-verification/request", "secver.request"],
    ])("%s %s rejects anonymous callers and passes the bearer's identity to %s", async (method, path, handler) => {
        const anon = await (request(app()) as any)[method](path).send({});
        expect(anon.status).toBe(401);
        expect(anon.body.error).toBe("missing_token");

        const ok = await (request(app()) as any)[method](path).set(AUTH).send({});
        expect(ok.status).toBe(200);
        expect(ok.body.handler).toBe(handler);
        expect(ok.body.user).toEqual({ id: "u1", clientId: "public-1", scope: "openid", role: "USER" });
    });

    it.each([
        ["get", "/oauth/authorize", "authorize.authorize", ["ip:api"]],
        ["get", "/oauth/sso/accounts", "sso.listAccounts", ["ip:api"]],
        ["post", "/oauth/sso/select", "sso.selectAccount", ["ip:api"]],
        ["get", "/oauth/providers/google/start", "federated.start", ["ip:api"]],
        ["get", "/oauth/providers/github/callback", "federated.callback", ["ip:api"]],
        ["post", "/oauth/security/enroll/mfa/start", "step.startMfaEnrollment", ["ip:sensitive"]],
        ["post", "/oauth/security/enroll/mfa/confirm", "step.confirmMfaEnrollment", ["ip:sensitive"]],
        ["post", "/oauth/security/verify/mfa", "step.verifyMfa", ["ip:sensitive"]],
        ["post", "/oauth/security/enroll/passkey/start", "step.startPasskeyEnrollment", ["ip:sensitive"]],
        ["post", "/oauth/security/enroll/passkey/confirm", "step.confirmPasskeyEnrollment", ["ip:sensitive"]],
        ["post", "/oauth/security/verify/passkey/start", "step.startPasskeyVerification", ["ip:sensitive"]],
        ["post", "/oauth/security/verify/passkey/confirm", "step.confirmPasskeyVerification", ["ip:sensitive"]],
        ["post", "/oauth/security/skip", "step.skip", ["ip:api"]],
    ])("%s %s is public, routed to %s with rate limit %j", async (method, path, handler, limits) => {
        const res = await (request(app()) as any)[method](path).send({});
        expect(res.status).toBe(200);
        expect(res.body.handler).toBe(handler);
        expect(res.body.limits).toEqual(limits);
    });

    it("provider routes expose the provider path parameter", async () => {
        const res = await request(app()).get("/oauth/providers/github/start");
        expect(res.body.params).toEqual({ provider: "github" });
    });

    it("sensitive self-service account routes are rate limited per user after authentication", async () => {
        for (const [method, path] of [
            ["post", "/oauth/account/mfa/disable"],
            ["post", "/oauth/account/passkeys/register/options"],
            ["post", "/oauth/account/passkeys/register/verify"],
            ["delete", "/oauth/account/passkeys/pk-1"],
            ["post", "/oauth/account/security-verification/confirm"],
        ]) {
            const res = await (request(app()) as any)[method](path).set(AUTH).send({});
            expect(res.body.limits).toEqual(["user:sensitive"]);
        }
        const enable = await request(app()).post("/oauth/account/mfa/enable").set(AUTH).send({});
        expect(enable.body).toMatchObject({ handler: "profile.enableMfa", limits: [] });
    });
});
