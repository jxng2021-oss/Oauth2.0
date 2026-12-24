import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Unit coverage for auth.middleware.ts `authenticate` (session cookie + access token, with
 * transparent refresh on a missing/expired access token) and `requireScope`.
 */

vi.mock("../../token/index.js", () => ({
    tokenService: { verifyAccessToken: vi.fn(), rotateCookieRefreshToken: vi.fn() },
}));

vi.mock("../../session/session.service.js", () => ({
    sessionService: { validateSession: vi.fn() },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: { userSession: { findUnique: vi.fn(), update: vi.fn() } },
}));

import { authenticate, requireScope } from "../auth.middleware.js";
import { AppError } from "../error.middleware.js";
import { tokenService } from "../../token/index.js";
import { sessionService } from "../../session/session.service.js";
import { prisma } from "../../lib/prisma.js";
import { env } from "../../lib/env.js";

function makeReq(cookies: Record<string, string>, headers: Record<string, string> = {}) {
    const lower: Record<string, string> = Object.fromEntries(
        Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
    );
    return {
        cookies,
        headers: lower,
        ip: "10.0.0.1",
        get: (name: string) => lower[name.toLowerCase()],
    } as any;
}

function makeRes() {
    return { cookie: vi.fn() } as any;
}

const PAYLOAD = { sub: "u1", clientId: "sys", scope: "openid profile", role: "USER" };

describe("authenticate", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (sessionService.validateSession as any).mockResolvedValue({ isValid: true });
        (prisma.userSession.findUnique as any).mockResolvedValue(null);
        (prisma.userSession.update as any).mockResolvedValue({});
    });

    it("rejects a request with no session cookie as 401 missing_session", async () => {
        const next = vi.fn();
        await authenticate(makeReq({}), makeRes(), next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401, code: "missing_session" }));
        expect(sessionService.validateSession).not.toHaveBeenCalled();
    });

    it("rejects an invalid/revoked session before looking at any token", async () => {
        (sessionService.validateSession as any).mockResolvedValue({ isValid: false });
        const next = vi.fn();
        await authenticate(makeReq({ session_token: "s", accounts_access_token: "at" }), makeRes(), next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401, code: "missing_session" }));
        expect(tokenService.verifyAccessToken).not.toHaveBeenCalled();
    });

    it("accepts a valid session + valid access token and sets req.user from the token payload", async () => {
        (tokenService.verifyAccessToken as any).mockResolvedValue(PAYLOAD);
        const req = makeReq({ session_token: "s", accounts_access_token: "at" });
        const next = vi.fn();

        await authenticate(req, makeRes(), next);

        expect(next).toHaveBeenCalledWith();
        expect(tokenService.verifyAccessToken).toHaveBeenCalledWith("at");
        expect(req.user).toEqual({ id: "u1", clientId: "sys", scope: "openid profile", role: "USER" });
    });

    it("touches lastActiveAt on a live DB session and ignores a failure of that background write", async () => {
        (prisma.userSession.findUnique as any).mockResolvedValue({
            id: "sess-row",
            revokedAt: null,
            expiresAt: new Date(Date.now() + 60_000),
            user: { id: "u1", role: "USER" },
        });
        (prisma.userSession.update as any).mockRejectedValue(new Error("db"));
        (tokenService.verifyAccessToken as any).mockResolvedValue(PAYLOAD);
        const next = vi.fn();

        await authenticate(makeReq({ session_token: "s", accounts_access_token: "at" }), makeRes(), next);

        expect(prisma.userSession.findUnique).toHaveBeenCalledWith({
            where: { sessionToken: "s" },
            include: { user: true },
        });
        expect(prisma.userSession.update).toHaveBeenCalledWith({
            where: { id: "sess-row" },
            data: { lastActiveAt: expect.any(Date) },
        });
        expect(next).toHaveBeenCalledWith();
    });

    it("does not touch a revoked DB session", async () => {
        (prisma.userSession.findUnique as any).mockResolvedValue({
            id: "sess-row",
            revokedAt: new Date(),
            expiresAt: new Date(Date.now() + 60_000),
            user: { id: "u1", role: "USER" },
        });
        (tokenService.verifyAccessToken as any).mockResolvedValue(PAYLOAD);
        await authenticate(makeReq({ session_token: "s", accounts_access_token: "at" }), makeRes(), vi.fn());
        expect(prisma.userSession.update).not.toHaveBeenCalled();
    });

    it("selects the console cookie pair when the request comes from the console origin", async () => {
        (tokenService.verifyAccessToken as any).mockResolvedValue(PAYLOAD);
        const req = makeReq(
            { session_token: "s", accounts_access_token: "wrong", console_access_token: "console-at" },
            { origin: new URL(env.CONSOLE_URL).origin }
        );
        await authenticate(req, makeRes(), vi.fn());
        expect(tokenService.verifyAccessToken).toHaveBeenCalledWith("console-at");
    });

    it("with no access token and no refresh token, fails 401 missing_token", async () => {
        const next = vi.fn();
        await authenticate(makeReq({ session_token: "s" }), makeRes(), next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401, code: "missing_token" }));
    });

    it("with no access token, rotates the refresh token and sets fresh cookies on the app's path", async () => {
        (tokenService.rotateCookieRefreshToken as any).mockResolvedValue({
            ...PAYLOAD,
            accessToken: "new-at",
            refreshToken: "new-rt",
        });
        const req = makeReq(
            { session_token: "s", admin_refresh_token: "old-rt" },
            { origin: new URL(env.ADMIN_URL).origin, "user-agent": "ua" }
        );
        const res = makeRes();
        const next = vi.fn();

        await authenticate(req, res, next);

        expect(tokenService.rotateCookieRefreshToken).toHaveBeenCalledWith("old-rt", "10.0.0.1", "ua");
        expect(res.cookie).toHaveBeenCalledWith(
            "admin_access_token",
            "new-at",
            expect.objectContaining({
                httpOnly: true,
                path: "/internal-admin",
                maxAge: 15 * 60 * 1000,
            })
        );
        expect(res.cookie).toHaveBeenCalledWith(
            "admin_refresh_token",
            "new-rt",
            expect.objectContaining({
                httpOnly: true,
                path: "/internal-admin",
                maxAge: 7 * 24 * 60 * 60 * 1000,
            })
        );
        expect(req.user).toEqual({ id: "u1", clientId: "sys", scope: "openid profile", role: "USER" });
        expect(next).toHaveBeenCalledWith();
    });

    it("with an expired access token, falls back to refresh rotation", async () => {
        (tokenService.verifyAccessToken as any).mockRejectedValue(new AppError(401, "token_expired", "expired"));
        (tokenService.rotateCookieRefreshToken as any).mockResolvedValue({
            ...PAYLOAD,
            accessToken: "a",
            refreshToken: "r",
        });
        const res = makeRes();
        const next = vi.fn();

        await authenticate(
            makeReq({ session_token: "s", accounts_access_token: "old", accounts_refresh_token: "rt" }),
            res,
            next
        );

        expect(tokenService.rotateCookieRefreshToken).toHaveBeenCalledWith("rt", "10.0.0.1", undefined);
        expect(res.cookie).toHaveBeenCalledWith("accounts_access_token", "a", expect.objectContaining({ path: "/" }));
        expect(next).toHaveBeenCalledWith();
    });

    it("does NOT refresh on an invalid (non-expired) access token — the verification error is returned", async () => {
        const bad = new AppError(401, "invalid_token", "bad signature");
        (tokenService.verifyAccessToken as any).mockRejectedValue(bad);
        const next = vi.fn();

        await authenticate(
            makeReq({ session_token: "s", accounts_access_token: "forged", accounts_refresh_token: "rt" }),
            makeRes(),
            next
        );

        expect(next).toHaveBeenCalledWith(bad);
        expect(tokenService.rotateCookieRefreshToken).not.toHaveBeenCalled();
    });

    it("sets Secure / SameSite=None cookies in production", async () => {
        const prev = process.env.NODE_ENV;
        process.env.NODE_ENV = "production";
        try {
            (tokenService.rotateCookieRefreshToken as any).mockResolvedValue({
                ...PAYLOAD,
                accessToken: "a",
                refreshToken: "r",
            });
            const res = makeRes();
            await authenticate(makeReq({ session_token: "s", accounts_refresh_token: "rt" }), res, vi.fn());
            expect(res.cookie).toHaveBeenCalledWith(
                "accounts_access_token",
                "a",
                expect.objectContaining({ secure: true, sameSite: "none" })
            );
        } finally {
            process.env.NODE_ENV = prev;
        }
    });
});

describe("requireScope", () => {
    it("rejects an unauthenticated request with 401", () => {
        const next = vi.fn();
        requireScope("openid")({} as any, {} as any, next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401, code: "unauthorized" }));
    });

    it("rejects when any required scope is missing with 403 insufficient_scope", () => {
        const next = vi.fn();
        requireScope("openid", "email")({ user: { scope: "openid profile" } } as any, {} as any, next);
        expect(next).toHaveBeenCalledWith(
            expect.objectContaining({
                statusCode: 403,
                code: "insufficient_scope",
                message: "Required scopes: openid, email",
            })
        );
    });

    it("passes when every required scope is present", () => {
        const next = vi.fn();
        requireScope("openid", "email")({ user: { scope: "email openid profile" } } as any, {} as any, next);
        expect(next).toHaveBeenCalledWith();
    });

    it("does not treat a scope prefix as a match", () => {
        const next = vi.fn();
        requireScope("email")({ user: { scope: "emails" } } as any, {} as any, next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    });
});
