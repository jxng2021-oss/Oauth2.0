import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "crypto";

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        userSession: {
            findUnique: vi.fn(),
            findMany: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            updateMany: vi.fn(),
            deleteMany: vi.fn(),
        },
    },
}));

vi.mock("../../metrics/metrics.service.js", () => ({
    metricsService: { incrementSessionTokenLookup: vi.fn(), setActiveUsers: vi.fn() },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logSessionRevoked: vi.fn() },
}));

vi.mock("../../admin-rbac/permission.service.js", () => ({
    permissionService: { isInternalAdmin: vi.fn() },
}));

vi.mock("../../security/security-revocation.service.js", () => ({
    securityRevocationService: { revokeAllForUser: vi.fn() },
}));

import { sessionService } from "../session.service.js";
import { sessionRepository } from "../session.repository.js";
import { sessionMiddleware } from "../session.middleware.js";
import { sessionController } from "../session.controller.js";
import { prisma } from "../../lib/prisma.js";
import { metricsService } from "../../metrics/metrics.service.js";
import { auditService } from "../../audit/audit.service.js";

const sha = (v: string) => crypto.createHash("sha256").update(v).digest("hex");
const NOW = new Date("2026-06-01T00:00:00Z");
const CHROME_WIN =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const IPHONE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

const userSession = prisma.userSession as any;

function row(overrides: Record<string, unknown> = {}) {
    return {
        id: "sess-1",
        userId: "u1",
        sessionToken: "hash",
        revokedAt: null,
        expiresAt: new Date(NOW.getTime() + 60_000),
        userAgent: CHROME_WIN,
        ipAddress: "203.0.113.5",
        lastActiveAt: null,
        createdAt: new Date("2026-05-01T00:00:00Z"),
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    userSession.update.mockResolvedValue({});
});
afterEach(() => vi.useRealTimers());

describe("sessionService.createSession", () => {
    it("stores only the hash of a fresh 256-bit token, parsed device info and a 7-day expiry, and returns the raw token", async () => {
        userSession.create.mockResolvedValue({});
        const raw = await sessionService.createSession("u1", CHROME_WIN, "203.0.113.5");

        expect(raw).toMatch(/^[0-9a-f]{64}$/);
        const { data } = userSession.create.mock.calls[0][0];
        expect(data.sessionToken).toBe(sha(raw));
        expect(data.userId).toBe("u1");
        expect(data.ipAddress).toBe("203.0.113.5");
        expect(data.expiresAt).toEqual(new Date(NOW.getTime() + 7 * 24 * 3600 * 1000));
        expect(data.lastActiveAt).toEqual(NOW);
        expect(JSON.parse(data.deviceInfo)).toEqual({
            browser: "Chrome",
            os: "Windows",
            device: "Desktop",
            deviceName: "Desktop",
        });
    });

    it("labels a phone as a mobile device and falls back to Unknown without a user agent", async () => {
        userSession.create.mockResolvedValue({});
        await sessionService.createSession("u1", IPHONE);
        const mobile = JSON.parse(userSession.create.mock.calls[0][0].data.deviceInfo);
        expect(mobile.device).toBe("mobile");
        expect(mobile.deviceName).toBe("iPhone");

        await sessionService.createSession("u1");
        const none = JSON.parse(userSession.create.mock.calls[1][0].data.deviceInfo);
        expect(none).toEqual({ browser: "Unknown", os: "Unknown", device: "Desktop", deviceName: "Desktop" });
    });
});

describe("sessionService.validateSession", () => {
    it("rejects an empty token without querying", async () => {
        expect(await sessionService.validateSession("")).toEqual({ userId: "", isValid: false });
        expect(userSession.findUnique).not.toHaveBeenCalled();
    });

    it("rejects an unknown token", async () => {
        userSession.findUnique.mockResolvedValue(null);
        expect(await sessionService.validateSession("raw")).toEqual({ userId: "", isValid: false });
    });

    it("rejects a revoked session", async () => {
        userSession.findUnique.mockResolvedValueOnce(row({ revokedAt: new Date() }));
        expect(await sessionService.validateSession("raw")).toEqual({ userId: "", isValid: false });
        expect(userSession.update).not.toHaveBeenCalled();
    });

    it("rejects an expired session", async () => {
        userSession.findUnique.mockResolvedValueOnce(row({ expiresAt: new Date(NOW.getTime() - 1) }));
        expect(await sessionService.validateSession("raw")).toEqual({ userId: "", isValid: false });
    });

    it("accepts a live session (looked up by hash) and touches lastActiveAt", async () => {
        userSession.findUnique.mockResolvedValueOnce(row());
        expect(await sessionService.validateSession("raw")).toEqual({ userId: "u1", isValid: true });
        expect(userSession.findUnique).toHaveBeenCalledWith({ where: { sessionToken: sha("raw") } });
        expect(userSession.update).toHaveBeenCalledWith({ where: { id: "sess-1" }, data: { lastActiveAt: NOW } });
    });

    it("a failure of the background lastActiveAt update does not fail validation", async () => {
        userSession.findUnique.mockResolvedValueOnce(row());
        userSession.update.mockRejectedValueOnce(new Error("db hiccup"));
        expect(await sessionService.validateSession("raw")).toEqual({ userId: "u1", isValid: true });
    });
});

describe("sessionService.getUserSessions", () => {
    it("flags only the session matching the current cookie as current and parses device info", async () => {
        const lastActive = new Date("2026-05-31T00:00:00Z");
        userSession.findMany.mockResolvedValue([
            row({ id: "sess-1", lastActiveAt: lastActive }),
            row({ id: "sess-2", userAgent: IPHONE }),
        ]);
        userSession.findUnique.mockResolvedValueOnce(row({ id: "sess-2" }));

        const list = await sessionService.getUserSessions("u1", "current-raw");

        expect(userSession.findMany).toHaveBeenCalledWith({
            where: { userId: "u1", revokedAt: null, expiresAt: { gt: NOW } },
            distinct: ["userAgent", "ipAddress"],
            orderBy: { lastActiveAt: "desc" },
        });
        expect(list.map((s) => [s.id, s.isCurrent])).toEqual([
            ["sess-1", false],
            ["sess-2", true],
        ]);
        expect(list[0].lastActive).toEqual(lastActive);
        expect(list[1].lastActive).toEqual(row().createdAt);
        expect(list[0].device).toMatchObject({
            browser: "Chrome",
            os: "Windows",
            deviceType: "desktop",
            deviceName: "Desktop Computer",
        });
        expect(list[1].device).toMatchObject({ os: "iOS", deviceType: "mobile", deviceName: "iPhone" });
        expect(list[0]).not.toHaveProperty("sessionToken");
    });

    it("without a current cookie, no session is current and no lookup by token happens", async () => {
        userSession.findMany.mockResolvedValue([row()]);
        const list = await sessionService.getUserSessions("u1");
        expect(list[0].isCurrent).toBe(false);
        expect(userSession.findUnique).not.toHaveBeenCalled();
    });
});

describe("sessionService.parseDeviceInfo", () => {
    it("falls back to Unknown / desktop for an unparseable agent", () => {
        expect(sessionService.parseDeviceInfo("")).toMatchObject({
            browser: "Unknown",
            os: "Unknown",
            deviceType: "desktop",
            deviceName: "Desktop Computer",
        });
    });
});

describe("sessionService revocation + metrics", () => {
    it("revokeAllOtherSessions revokes every active session except the caller's", async () => {
        userSession.findUnique.mockResolvedValueOnce(row({ id: "keep" }));
        await sessionService.revokeAllOtherSessions("u1", "raw");
        expect(userSession.updateMany).toHaveBeenCalledWith({
            where: { userId: "u1", id: { not: "keep" }, revokedAt: null },
            data: { revokedAt: NOW },
        });
    });

    it("revokeAllOtherSessions with an unresolvable current cookie revokes all sessions", async () => {
        userSession.findUnique.mockResolvedValue(null);
        await sessionService.revokeAllOtherSessions("u1", "bogus");
        expect(userSession.updateMany).toHaveBeenCalledWith({
            where: { userId: "u1", revokedAt: null },
            data: { revokedAt: NOW },
        });
    });

    it("revokeSession revokes by row id", async () => {
        await sessionService.revokeSession("sess-9");
        expect(userSession.update).toHaveBeenCalledWith({ where: { id: "sess-9" }, data: { revokedAt: NOW } });
    });

    it("revokeSessionByToken revokes the row resolved from the raw cookie, and is a no-op for unknown tokens", async () => {
        userSession.findUnique.mockResolvedValueOnce(row({ id: "sess-3" }));
        await sessionService.revokeSessionByToken("raw");
        expect(userSession.updateMany).toHaveBeenCalledWith({
            where: { id: "sess-3", revokedAt: null },
            data: { revokedAt: NOW },
        });

        userSession.updateMany.mockClear();
        userSession.findUnique.mockResolvedValue(null);
        await sessionService.revokeSessionByToken("unknown");
        expect(userSession.updateMany).not.toHaveBeenCalled();
    });

    it("revokeAllUserSessions returns how many active sessions were revoked", async () => {
        userSession.updateMany.mockResolvedValue({ count: 4 });
        expect(await sessionService.revokeAllUserSessions("u1")).toBe(4);
        expect(userSession.updateMany).toHaveBeenCalledWith({
            where: { userId: "u1", revokedAt: null },
            data: { revokedAt: NOW },
        });
    });

    it("getActiveSessionCount counts distinct users with live sessions and publishes the gauge", async () => {
        userSession.findMany.mockResolvedValue([{ userId: "a" }, { userId: "b" }, { userId: "a" }]);
        expect(await sessionService.getActiveSessionCount()).toBe(2);
        expect(userSession.findMany).toHaveBeenCalledWith({
            where: { revokedAt: null, expiresAt: { gt: NOW } },
            select: { userId: true },
        });
        expect(metricsService.setActiveUsers).toHaveBeenCalledWith(2);
    });
});

describe("sessionRepository", () => {
    it("resolveByRawToken prefers the hashed lookup and records a 'hashed' metric", async () => {
        userSession.findUnique.mockResolvedValueOnce(row());
        await sessionRepository.resolveByRawToken("raw");
        expect(userSession.findUnique).toHaveBeenCalledTimes(1);
        expect(metricsService.incrementSessionTokenLookup).toHaveBeenCalledWith("hashed");
    });

    it("resolveByRawToken falls back to the legacy raw lookup and records 'legacy'", async () => {
        userSession.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(row());
        expect(await sessionRepository.resolveByRawToken("raw")).toMatchObject({ id: "sess-1" });
        expect(userSession.findUnique).toHaveBeenNthCalledWith(2, { where: { sessionToken: "raw" } });
        expect(metricsService.incrementSessionTokenLookup).toHaveBeenCalledWith("legacy");
    });

    it("resolveByRawToken returns null without a metric when neither lookup matches", async () => {
        userSession.findUnique.mockResolvedValue(null);
        expect(await sessionRepository.resolveByRawToken("raw")).toBeNull();
        expect(metricsService.incrementSessionTokenLookup).not.toHaveBeenCalled();
    });

    it("updateLastActive updates the resolved row and does nothing for an unknown token", async () => {
        userSession.findUnique.mockResolvedValueOnce(row({ id: "sess-7" }));
        await sessionRepository.updateLastActive("raw");
        expect(userSession.update).toHaveBeenCalledWith({ where: { id: "sess-7" }, data: { lastActiveAt: NOW } });

        userSession.update.mockClear();
        userSession.findUnique.mockResolvedValue(null);
        await sessionRepository.updateLastActive("raw");
        expect(userSession.update).not.toHaveBeenCalled();
    });

    it("cleanupExpired deletes sessions whose expiry has passed", async () => {
        await sessionRepository.cleanupExpired();
        expect(userSession.deleteMany).toHaveBeenCalledWith({ where: { expiresAt: { lt: NOW } } });
    });

    it("findByToken looks up by row id including the user", async () => {
        userSession.findUnique.mockResolvedValue(row());
        await sessionRepository.findByToken("sess-1");
        expect(userSession.findUnique).toHaveBeenCalledWith({ where: { id: "sess-1" }, include: { user: true } });
    });
});

describe("sessionMiddleware", () => {
    it("attaches req.session for a valid cookie", async () => {
        userSession.findUnique.mockResolvedValueOnce(row());
        const req: any = { cookies: { session_token: "raw" } };
        const next = vi.fn();
        await sessionMiddleware(req, {} as any, next);
        expect(req.session).toEqual({ userId: "u1", sessionToken: "raw" });
        expect(next).toHaveBeenCalledWith();
    });

    it("leaves req.session unset for an invalid cookie but still continues", async () => {
        userSession.findUnique.mockResolvedValue(null);
        const req: any = { cookies: { session_token: "bad" } };
        const next = vi.fn();
        await sessionMiddleware(req, {} as any, next);
        expect(req.session).toBeUndefined();
        expect(next).toHaveBeenCalledTimes(1);
    });

    it("continues without any lookup when there is no cookie", async () => {
        const req: any = {};
        const next = vi.fn();
        await sessionMiddleware(req, {} as any, next);
        expect(userSession.findUnique).not.toHaveBeenCalled();
        expect(next).toHaveBeenCalledTimes(1);
    });
});

describe("sessionController", () => {
    const reqFor = (extra: Record<string, unknown> = {}): any => ({
        user: { id: "u1" },
        cookies: { session_token: "raw" },
        ip: "203.0.113.5",
        get: () => "ua",
        params: {},
        ...extra,
    });

    it("getSessions returns the caller's sessions", async () => {
        userSession.findMany.mockResolvedValue([row()]);
        userSession.findUnique.mockResolvedValueOnce(row());
        const res: any = { json: vi.fn() };
        const next = vi.fn();
        await sessionController.getSessions(reqFor(), res, next);
        expect(userSession.findMany.mock.calls[0][0].where.userId).toBe("u1");
        expect(res.json.mock.calls[0][0]).toHaveLength(1);
        expect(res.json.mock.calls[0][0][0].isCurrent).toBe(true);
    });

    it("getSessions forwards errors to next", async () => {
        const err = new Error("x");
        userSession.findMany.mockRejectedValue(err);
        const next = vi.fn();
        await sessionController.getSessions(reqFor(), { json: vi.fn() } as any, next);
        expect(next).toHaveBeenCalledWith(err);
    });

    it("revokeAllOtherSessions revokes others and audits with scope 'others'", async () => {
        userSession.findUnique.mockResolvedValueOnce(row({ id: "keep" }));
        const res: any = { json: vi.fn() };
        await sessionController.revokeAllOtherSessions(reqFor(), res, vi.fn());
        expect(userSession.updateMany.mock.calls[0][0].where).toEqual({
            userId: "u1",
            id: { not: "keep" },
            revokedAt: null,
        });
        expect(auditService.logSessionRevoked).toHaveBeenCalledWith("u1", "others", "203.0.113.5", "ua");
        expect(res.json).toHaveBeenCalledWith({ message: "All other sessions revoked successfully" });
    });

    it("revokeAllOtherSessions forwards errors and does not audit", async () => {
        userSession.findUnique.mockRejectedValue(new Error("x"));
        const next = vi.fn();
        await sessionController.revokeAllOtherSessions(reqFor(), { json: vi.fn() } as any, next);
        expect(next).toHaveBeenCalledWith(expect.any(Error));
        expect(auditService.logSessionRevoked).not.toHaveBeenCalled();
    });

    it("revokeSession returns 404 session_not_found for an unknown session id", async () => {
        userSession.findUnique.mockResolvedValue(null);
        const next = vi.fn();
        await sessionController.revokeSession(
            reqFor({ params: { sessionToken: "nope" } }),
            { json: vi.fn() } as any,
            next
        );
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 404, code: "session_not_found" });
        expect(userSession.update).not.toHaveBeenCalled();
    });
});
