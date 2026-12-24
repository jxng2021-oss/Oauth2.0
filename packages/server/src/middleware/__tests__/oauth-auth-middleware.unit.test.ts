import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Unit coverage for oauth-auth.middleware.ts — bearer-header or first-party-cookie access-token
 * authentication used by the OAuth/OIDC resource endpoints, plus its requireScope.
 */

vi.mock("../../token/index.js", () => ({
    tokenService: { verifyAccessToken: vi.fn() },
}));

import { authenticate, requireScope } from "../oauth-auth.middleware.js";
import { AppError } from "../error.middleware.js";
import { tokenService } from "../../token/index.js";
import { env } from "../../lib/env.js";

const PAYLOAD = { sub: "u1", clientId: "client-1", scope: "openid email", role: "USER" };

function makeReq(headers: Record<string, string> = {}, cookies: Record<string, string> = {}) {
    return { headers, cookies } as any;
}

describe("oauth authenticate", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (tokenService.verifyAccessToken as any).mockResolvedValue(PAYLOAD);
    });

    it("prefers a Bearer Authorization header and trims it", async () => {
        const req = makeReq({ authorization: "Bearer   header-token  " }, { accounts_access_token: "cookie-token" });
        const next = vi.fn();
        await authenticate(req, {} as any, next);
        expect(tokenService.verifyAccessToken).toHaveBeenCalledWith("header-token");
        expect(req.user).toEqual({ id: "u1", clientId: "client-1", scope: "openid email", role: "USER" });
        expect(next).toHaveBeenCalledWith();
    });

    it("ignores a non-Bearer Authorization scheme and falls back to the app cookie", async () => {
        const req = makeReq({ authorization: "Basic abc" }, { accounts_access_token: "cookie-token" });
        await authenticate(req, {} as any, vi.fn());
        expect(tokenService.verifyAccessToken).toHaveBeenCalledWith("cookie-token");
    });

    it("reads the oauth-app cookie when the request comes from the oauth origin", async () => {
        const req = makeReq(
            { origin: new URL(env.OAUTH_URL).origin },
            { oauth_access_token: "oauth-cookie", accounts_access_token: "other" }
        );
        await authenticate(req, {} as any, vi.fn());
        expect(tokenService.verifyAccessToken).toHaveBeenCalledWith("oauth-cookie");
    });

    it("rejects a request with no token at all as 401 missing_token", async () => {
        const next = vi.fn();
        await authenticate(makeReq(), {} as any, next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401, code: "missing_token" }));
        expect(tokenService.verifyAccessToken).not.toHaveBeenCalled();
    });

    it("an empty Bearer value falls back to the cookie rather than verifying an empty token", async () => {
        const next = vi.fn();
        await authenticate(makeReq({ authorization: "Bearer " }), {} as any, next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: "missing_token" }));
    });

    it("propagates a token verification failure and leaves req.user unset", async () => {
        const err = new AppError(401, "invalid_token", "bad");
        (tokenService.verifyAccessToken as any).mockRejectedValue(err);
        const req = makeReq({ authorization: "Bearer x" });
        const next = vi.fn();
        await authenticate(req, {} as any, next);
        expect(next).toHaveBeenCalledWith(err);
        expect(req.user).toBeUndefined();
    });
});

describe("oauth requireScope", () => {
    it("401s without a user, 403s on a missing scope, passes with all scopes", () => {
        const n1 = vi.fn(),
            n2 = vi.fn(),
            n3 = vi.fn();
        requireScope("email")({} as any, {} as any, n1);
        requireScope("email", "profile")({ user: { scope: "openid email" } } as any, {} as any, n2);
        requireScope("email")({ user: { scope: "openid email" } } as any, {} as any, n3);
        expect(n1).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
        expect(n2).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403, code: "insufficient_scope" }));
        expect(n3).toHaveBeenCalledWith();
    });
});
