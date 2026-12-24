import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "crypto";

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        ssoSession: {
            findMany: vi.fn(),
            findUnique: vi.fn(),
            upsert: vi.fn(),
            deleteMany: vi.fn(),
        },
    },
}));

vi.mock("../../oauth/services/authorization-code.service.js", () => ({
    authorizationCodeService: { getOAuthSession: vi.fn() },
}));

vi.mock("../../oauth/services/consent-flow.service.js", () => ({
    consentFlowService: { continueAuthorization: vi.fn() },
}));

import { ssoService, SSO_COOKIE_NAME } from "../sso.service.js";
import { ssoController } from "../sso.controller.js";
import { prisma } from "../../lib/prisma.js";
import { authorizationCodeService } from "../../oauth/services/authorization-code.service.js";
import { consentFlowService } from "../../oauth/services/consent-flow.service.js";

const sha = (v: string) => crypto.createHash("sha256").update(v).digest("hex");
const RAW = "browser-token-raw";
const NOW = new Date("2026-06-01T00:00:00Z");

function reqWith(cookie?: string, extra: Record<string, unknown> = {}): any {
    return { cookies: cookie ? { [SSO_COOKIE_NAME]: cookie } : {}, ip: "198.51.100.7", get: () => "ua/1", ...extra };
}

describe("ssoService", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(NOW);
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
    });

    it("listAccounts returns [] without touching the DB when there is no SSO cookie", async () => {
        expect(await ssoService.listAccounts(reqWith())).toEqual([]);
        expect(prisma.ssoSession.findMany).not.toHaveBeenCalled();
    });

    it("listAccounts queries by the hashed cookie for unexpired rows and maps user profile fields", async () => {
        const lastUsedAt = new Date("2026-05-30T00:00:00Z");
        (prisma.ssoSession.findMany as any).mockResolvedValue([
            {
                userId: "u1",
                lastUsedAt,
                user: { email: "a@x.io", givenName: "A", familyName: "B", picture: "p.png", passwordHash: "secret" },
            },
        ]);

        const accounts = await ssoService.listAccounts(reqWith(RAW));

        expect(prisma.ssoSession.findMany).toHaveBeenCalledWith({
            where: { browserToken: sha(RAW), expiresAt: { gt: NOW } },
            include: { user: true },
            orderBy: { lastUsedAt: "desc" },
        });
        expect(accounts).toEqual([
            { userId: "u1", email: "a@x.io", givenName: "A", familyName: "B", picture: "p.png", lastUsedAt },
        ]);
    });

    it("isRecognized is false without a cookie", async () => {
        expect(await ssoService.isRecognized(reqWith(), "u1")).toBe(false);
        expect(prisma.ssoSession.findUnique).not.toHaveBeenCalled();
    });

    it("isRecognized is false when no row exists for (browser, user)", async () => {
        (prisma.ssoSession.findUnique as any).mockResolvedValue(null);
        expect(await ssoService.isRecognized(reqWith(RAW), "u1")).toBe(false);
        expect(prisma.ssoSession.findUnique).toHaveBeenCalledWith({
            where: { browserToken_userId: { browserToken: sha(RAW), userId: "u1" } },
        });
    });

    it("isRecognized is false for an expired row and true for an unexpired one", async () => {
        (prisma.ssoSession.findUnique as any).mockResolvedValueOnce({ expiresAt: new Date(NOW.getTime() - 1) });
        expect(await ssoService.isRecognized(reqWith(RAW), "u1")).toBe(false);
        (prisma.ssoSession.findUnique as any).mockResolvedValueOnce({ expiresAt: new Date(NOW.getTime() + 1000) });
        expect(await ssoService.isRecognized(reqWith(RAW), "u1")).toBe(true);
    });

    it("recordLogin reuses the existing browser cookie, upserts a 30-day row keyed by its hash and refreshes the cookie", async () => {
        const res: any = { cookie: vi.fn() };
        await ssoService.recordLogin(reqWith(RAW), res, "u1");

        const expiresAt = new Date(NOW.getTime() + 30 * 24 * 60 * 60 * 1000);
        expect(prisma.ssoSession.upsert).toHaveBeenCalledWith({
            where: { browserToken_userId: { browserToken: sha(RAW), userId: "u1" } },
            update: { lastUsedAt: NOW, expiresAt },
            create: { browserToken: sha(RAW), userId: "u1", expiresAt },
        });
        expect(res.cookie).toHaveBeenCalledWith(SSO_COOKIE_NAME, RAW, {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            maxAge: 30 * 24 * 60 * 60 * 1000,
        });
    });

    it("recordLogin mints a fresh random 256-bit browser token when none exists, storing only its hash", async () => {
        const res: any = { cookie: vi.fn() };
        await ssoService.recordLogin(reqWith(), res, "u1");

        const raw = res.cookie.mock.calls[0][1] as string;
        expect(raw).toMatch(/^[0-9a-f]{64}$/);
        const arg = (prisma.ssoSession.upsert as any).mock.calls[0][0];
        expect(arg.create.browserToken).toBe(sha(raw));
        expect(arg.create.browserToken).not.toBe(raw);
    });

    it("recordLogin uses secure SameSite=None cookies in production", async () => {
        vi.stubEnv("NODE_ENV", "production");
        const res: any = { cookie: vi.fn() };
        await ssoService.recordLogin(reqWith(RAW), res, "u1");
        expect(res.cookie.mock.calls[0][2]).toMatchObject({ httpOnly: true, secure: true, sameSite: "none" });
    });

    it("revokeAccount is a no-op without a cookie", async () => {
        expect(await ssoService.revokeAccount(reqWith(), "u1")).toBe(false);
        expect(prisma.ssoSession.deleteMany).not.toHaveBeenCalled();
    });

    it("revokeAccount deletes only this user's row for this browser and reports whether anything was removed", async () => {
        (prisma.ssoSession.deleteMany as any).mockResolvedValueOnce({ count: 1 });
        expect(await ssoService.revokeAccount(reqWith(RAW), "u1")).toBe(true);
        expect(prisma.ssoSession.deleteMany).toHaveBeenCalledWith({ where: { browserToken: sha(RAW), userId: "u1" } });

        (prisma.ssoSession.deleteMany as any).mockResolvedValueOnce({ count: 0 });
        expect(await ssoService.revokeAccount(reqWith(RAW), "u1")).toBe(false);
    });
});

describe("ssoController", () => {
    beforeEach(() => vi.clearAllMocks());

    it("listAccounts returns only the public profile fields (no lastUsedAt or other data)", async () => {
        (prisma.ssoSession.findMany as any).mockResolvedValue([
            {
                userId: "u1",
                lastUsedAt: new Date(),
                user: { email: "a@x.io", givenName: null, familyName: null, picture: null },
            },
        ]);
        const res: any = { json: vi.fn() };
        const next = vi.fn();
        await ssoController.listAccounts(reqWith(RAW), res, next);

        expect(next).not.toHaveBeenCalled();
        expect(res.json).toHaveBeenCalledWith({
            accounts: [{ userId: "u1", email: "a@x.io", givenName: null, familyName: null, picture: null }],
        });
    });

    it("listAccounts forwards DB errors to next", async () => {
        const err = new Error("db down");
        (prisma.ssoSession.findMany as any).mockRejectedValue(err);
        const res: any = { json: vi.fn() };
        const next = vi.fn();
        await ssoController.listAccounts(reqWith(RAW), res, next);
        expect(next).toHaveBeenCalledWith(err);
        expect(res.json).not.toHaveBeenCalled();
    });

    it("selectAccount rejects a request missing session_id or user_id with 400 invalid_request", async () => {
        const next = vi.fn();
        await ssoController.selectAccount(reqWith(RAW, { body: { session_id: "s1" } }), { json: vi.fn() } as any, next);
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, code: "invalid_request" });
    });

    it("selectAccount refuses (403) an account that was never signed in on this browser and does not continue the flow", async () => {
        (prisma.ssoSession.findUnique as any).mockResolvedValue(null);
        const next = vi.fn();
        await ssoController.selectAccount(
            reqWith(RAW, { body: { session_id: "s1", user_id: "victim" } }),
            { json: vi.fn() } as any,
            next
        );

        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403, code: "invalid_grant" });
        expect(authorizationCodeService.getOAuthSession).not.toHaveBeenCalled();
        expect(consentFlowService.continueAuthorization).not.toHaveBeenCalled();
    });

    it("selectAccount continues the authorization for a recognized account, records the login and returns the redirect", async () => {
        (prisma.ssoSession.findUnique as any).mockResolvedValue({ expiresAt: new Date(Date.now() + 60_000) });
        const oauthSession = { clientId: "c1" };
        (authorizationCodeService.getOAuthSession as any).mockResolvedValue(oauthSession);
        (consentFlowService.continueAuthorization as any).mockResolvedValue({ redirect: "https://app/cb?code=x" });
        const res: any = { json: vi.fn(), cookie: vi.fn() };
        const next = vi.fn();

        await ssoController.selectAccount(reqWith(RAW, { body: { session_id: "s1", user_id: "u1" } }), res, next);

        expect(next).not.toHaveBeenCalled();
        expect(authorizationCodeService.getOAuthSession).toHaveBeenCalledWith("s1");
        expect(consentFlowService.continueAuthorization).toHaveBeenCalledWith({
            sessionId: "s1",
            oauthSession,
            userId: "u1",
            ip: "198.51.100.7",
            userAgent: "ua/1",
        });
        expect(prisma.ssoSession.upsert).toHaveBeenCalledTimes(1);
        expect(res.json).toHaveBeenCalledWith({ redirect: "https://app/cb?code=x" });
    });
});
