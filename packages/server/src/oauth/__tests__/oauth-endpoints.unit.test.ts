import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        user: { findUnique: vi.fn() },
        oAuthClient: { findUnique: vi.fn() },
    },
}));

vi.mock("../../identity/identity-resolution.service.js", () => ({
    identityResolutionService: { getEffectiveAccess: vi.fn() },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: { revokeToken: vi.fn() },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logTokenRevoked: vi.fn() },
}));

vi.mock("../../webhooks/webhooks.service.js", () => ({
    webhookService: { deliverEventForClient: vi.fn() },
}));

import { renderOAuthErrorPage } from "../oauth-error-page.js";
import { userinfoController } from "../controllers/userinfo.controller.js";
import { effectiveAccessController } from "../controllers/effective-access.controller.js";
import { revokeController } from "../controllers/revoke.controller.js";
import { tokenValidator } from "../validators/token.validator.js";
import { scopeService } from "../services/scope.service.js";
import { prisma } from "../../lib/prisma.js";
import { identityResolutionService } from "../../identity/identity-resolution.service.js";
import { tokenService } from "../../token/index.js";
import { auditService } from "../../audit/audit.service.js";
import { webhookService } from "../../webhooks/webhooks.service.js";

function htmlRes() {
    const res: any = {};
    res.status = vi.fn(() => res);
    res.type = vi.fn(() => res);
    res.send = vi.fn(() => res);
    res.json = vi.fn(() => res);
    return res;
}

const USER = {
    id: "u1",
    email: "u1@example.com",
    emailVerified: true,
    givenName: "Ada",
    familyName: "Lovelace",
    picture: "https://img/p.png",
};

beforeEach(() => vi.clearAllMocks());

describe("renderOAuthErrorPage", () => {
    it("sends an HTML page with the given status showing the message and code", () => {
        const res = htmlRes();
        renderOAuthErrorPage(res, 401, "invalid_client", "Client not found or inactive");
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.type).toHaveBeenCalledWith("html");
        const html = res.send.mock.calls[0][0] as string;
        expect(html).toContain("<!DOCTYPE html>");
        expect(html).toContain("<p>Client not found or inactive</p>");
        expect(html).toContain(`<div class="code">invalid_client</div>`);
    });

    it("HTML-escapes attacker-influenced message and code text", () => {
        const res = htmlRes();
        renderOAuthErrorPage(res, 400, `"><script>alert(1)</script>`, `Tom & Jerry's <b>"bad"</b>`);
        const html = res.send.mock.calls[0][0] as string;
        expect(html).not.toContain("<script>");
        expect(html).not.toContain("<b>");
        expect(html).toContain("&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;");
        expect(html).toContain("Tom &amp; Jerry&#39;s &lt;b&gt;&quot;bad&quot;&lt;/b&gt;");
    });
});

describe("scopeService", () => {
    it("buildClaims always returns sub and only adds email / profile claims for granted scopes", () => {
        expect(scopeService.buildClaims(USER, "openid")).toEqual({ sub: "u1" });
        expect(scopeService.buildClaims(USER, "openid email")).toEqual({
            sub: "u1",
            email: "u1@example.com",
            email_verified: true,
        });
        expect(scopeService.buildClaims(USER, "openid profile")).toEqual({
            sub: "u1",
            name: "Ada Lovelace",
            given_name: "Ada",
            family_name: "Lovelace",
            picture: "https://img/p.png",
        });
    });

    it("buildClaims omits name when either name part is missing and maps null fields to undefined", () => {
        const claims = scopeService.buildClaims({ ...USER, familyName: null, picture: null }, "profile");
        expect(claims.name).toBeUndefined();
        expect(claims.given_name).toBe("Ada");
        expect(claims.family_name).toBeUndefined();
        expect(claims.picture).toBeUndefined();
    });

    it("validateAgainstClient keeps only scopes the client is allowed and falls back to openid", () => {
        expect(scopeService.validateAgainstClient("openid email write", "openid email")).toBe("openid email");
        expect(scopeService.validateAgainstClient("write", "openid email")).toBe("openid");
    });
});

describe("tokenValidator", () => {
    it("requires grant_type", () => {
        expect(() => tokenValidator.validate({})).toThrow(
            expect.objectContaining({ statusCode: 400, code: "invalid_request" })
        );
    });

    it("rejects unsupported grant types such as password or client_credentials", () => {
        for (const g of ["password", "client_credentials", "implicit"]) {
            expect(() => tokenValidator.validate({ grant_type: g })).toThrow(
                expect.objectContaining({ statusCode: 400, code: "unsupported_grant_type" })
            );
        }
    });

    it("authorization_code requires code, client_id and redirect_uri", () => {
        const full = { grant_type: "authorization_code", code: "c", client_id: "id", redirect_uri: "https://a/cb" };
        for (const missing of ["code", "client_id", "redirect_uri"]) {
            const body: Record<string, unknown> = { ...full };
            delete body[missing];
            expect(() => tokenValidator.validate(body)).toThrow(expect.objectContaining({ code: "invalid_request" }));
        }
    });

    it("authorization_code returns the normalized grant, treating an empty code_verifier as absent", () => {
        expect(
            tokenValidator.validate({
                grant_type: "authorization_code",
                code: "c",
                client_id: "id",
                redirect_uri: "https://a/cb",
                client_secret: "s",
                code_verifier: "",
            })
        ).toEqual({
            grant_type: "authorization_code",
            code: "c",
            client_id: "id",
            client_secret: "s",
            code_verifier: undefined,
            redirect_uri: "https://a/cb",
        });
        expect(
            tokenValidator.validate({
                grant_type: "authorization_code",
                code: "c",
                client_id: "id",
                redirect_uri: "https://a/cb",
                code_verifier: "v",
            })
        ).toMatchObject({ code_verifier: "v", client_secret: undefined });
    });

    it("refresh_token requires refresh_token and client_id and returns the normalized grant", () => {
        expect(() => tokenValidator.validate({ grant_type: "refresh_token", client_id: "id" })).toThrow(
            expect.objectContaining({ code: "invalid_request" })
        );
        expect(() => tokenValidator.validate({ grant_type: "refresh_token", refresh_token: "r" })).toThrow(
            expect.objectContaining({ code: "invalid_request" })
        );
        expect(
            tokenValidator.validate({
                grant_type: "refresh_token",
                refresh_token: "r",
                client_id: "id",
                client_secret: "s",
            })
        ).toEqual({
            grant_type: "refresh_token",
            refresh_token: "r",
            client_id: "id",
            client_secret: "s",
        });
    });
});

describe("userinfoController.getUserInfo", () => {
    it("returns claims limited to the access token's scope", async () => {
        (prisma.user.findUnique as any).mockResolvedValue({ ...USER, passwordHash: "secret" });
        const res: any = { json: vi.fn() };
        const next = vi.fn();
        await userinfoController.getUserInfo({ user: { id: "u1", scope: "openid email" } } as any, res, next);
        expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: "u1" } });
        expect(res.json).toHaveBeenCalledWith({ sub: "u1", email: "u1@example.com", email_verified: true });
    });

    it("404s when the token's user no longer exists", async () => {
        (prisma.user.findUnique as any).mockResolvedValue(null);
        const next = vi.fn();
        await userinfoController.getUserInfo(
            { user: { id: "gone", scope: "openid" } } as any,
            { json: vi.fn() } as any,
            next
        );
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404, code: "user_not_found" });
    });
});

describe("effectiveAccessController.getEffectiveAccess", () => {
    it("resolves the token's public client_id to its application and returns role names + permission keys only", async () => {
        (prisma.oAuthClient.findUnique as any).mockResolvedValue({ applicationId: "app-1" });
        (identityResolutionService.getEffectiveAccess as any).mockResolvedValue({
            roles: [
                { id: "r1", name: "admin", archived: false },
                { id: "r2", name: "viewer" },
            ],
            permissions: ["docs:read", "docs:write"],
            groups: [{ id: "g1" }],
        });
        const res: any = { json: vi.fn() };
        const next = vi.fn();
        await effectiveAccessController.getEffectiveAccess(
            { user: { id: "u1", clientId: "public-1" } } as any,
            res,
            next
        );

        expect(prisma.oAuthClient.findUnique).toHaveBeenCalledWith({
            where: { clientId: "public-1" },
            select: { applicationId: true },
        });
        expect(identityResolutionService.getEffectiveAccess).toHaveBeenCalledWith("app-1", "u1");
        expect(res.json).toHaveBeenCalledWith({ roles: ["admin", "viewer"], permissions: ["docs:read", "docs:write"] });
    });

    it("404s when the token's client no longer exists", async () => {
        (prisma.oAuthClient.findUnique as any).mockResolvedValue(null);
        const next = vi.fn();
        await effectiveAccessController.getEffectiveAccess(
            { user: { id: "u1", clientId: "gone" } } as any,
            { json: vi.fn() } as any,
            next
        );
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404, code: "client_not_found" });
        expect(identityResolutionService.getEffectiveAccess).not.toHaveBeenCalled();
    });
});

describe("revokeController.revoke", () => {
    function call(body: Record<string, unknown>) {
        const req: any = { body, user: { id: "u1" }, ip: "203.0.113.3", get: () => "ua" };
        const res = htmlRes();
        const next = vi.fn();
        return { req, res, next };
    }

    it("400s when no token is supplied", async () => {
        const { req, res, next } = call({});
        await revokeController.revoke(req, res, next);
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({ error: "invalid_request", message: "token is required" });
        expect(tokenService.revokeToken).not.toHaveBeenCalled();
    });

    it("treats the token as an access token unless hinted refresh_token, scoped to the caller", async () => {
        (tokenService.revokeToken as any).mockResolvedValue(null);
        const a = call({ token: "t1" });
        await revokeController.revoke(a.req, a.res, a.next);
        expect(tokenService.revokeToken).toHaveBeenLastCalledWith("t1", "ACCESS", "u1");

        const b = call({ token: "t2", token_type_hint: "refresh_token" });
        await revokeController.revoke(b.req, b.res, b.next);
        expect(tokenService.revokeToken).toHaveBeenLastCalledWith("t2", "REFRESH", "u1");
    });

    it("audits and fires token.revoked when a token was actually revoked", async () => {
        (tokenService.revokeToken as any).mockResolvedValue({ userId: "u1", oauthClientId: "row-1" });
        const { req, res, next } = call({ token: "t1" });
        await revokeController.revoke(req, res, next);
        expect(auditService.logTokenRevoked).toHaveBeenCalledWith("u1", "row-1", "203.0.113.3", "ua");
        expect(webhookService.deliverEventForClient).toHaveBeenCalledWith("token.revoked", "row-1", {
            clientId: "row-1",
            userId: "u1",
        });
        expect(res.status).toHaveBeenCalledWith(200);
    });

    it("returns 200 without auditing for an unknown or non-owned token (RFC 7009)", async () => {
        (tokenService.revokeToken as any).mockResolvedValue(null);
        const { req, res, next } = call({ token: "not-mine" });
        await revokeController.revoke(req, res, next);
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({ message: "Token revoked" });
        expect(auditService.logTokenRevoked).not.toHaveBeenCalled();
        expect(webhookService.deliverEventForClient).not.toHaveBeenCalled();
    });

    it("forwards unexpected errors", async () => {
        (tokenService.revokeToken as any).mockRejectedValue(new Error("db"));
        const { req, res, next } = call({ token: "t" });
        await revokeController.revoke(req, res, next);
        expect(next).toHaveBeenCalledWith(expect.any(Error));
    });
});
