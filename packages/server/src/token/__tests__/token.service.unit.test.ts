import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "crypto";
import jwt from "jsonwebtoken";

const KEYS = vi.hoisted(() => {
    const c = require("crypto");
    const gen = () =>
        c.generateKeyPairSync("rsa", {
            modulusLength: 2048,
            publicKeyEncoding: { type: "spki", format: "pem" },
            privateKeyEncoding: { type: "pkcs8", format: "pem" },
        });
    return { main: gen(), other: gen() };
});

vi.mock("../../keys/key.service.js", () => ({
    keyService: { getActiveKey: vi.fn(), getKeyByKid: vi.fn() },
}));

vi.mock("../../lib/redis.js", () => ({
    redis: { get: vi.fn(), setex: vi.fn(), set: vi.fn(), del: vi.fn(), pipeline: vi.fn() },
}));

vi.mock("../../lib/prisma.js", () => {
    const m = () => ({
        findUnique: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        createMany: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        upsert: vi.fn(),
    });
    const prisma: any = { accessToken: m(), refreshToken: m(), tokenBlacklist: m(), oAuthClient: m() };
    prisma.$transaction = vi.fn((fn: any) => fn(prisma));
    return { prisma };
});

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logTokenReuseDetected: vi.fn(), logTokenRefreshed: vi.fn() },
}));

vi.mock("../../metrics/metrics.service.js", () => ({
    metricsService: { incrementRefreshTokenAbsoluteCeilingHit: vi.fn() },
}));

import { tokenService } from "../token.service.js";
import { blacklistService } from "../blacklist.service.js";
import { keyService } from "../../keys/key.service.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { auditService } from "../../audit/audit.service.js";
import { metricsService } from "../../metrics/metrics.service.js";
import { env } from "../../lib/env.js";

const p = prisma as any;
const r = redis as any;
const sha = (v: string) => crypto.createHash("sha256").update(v).digest("hex");
const NOW = new Date("2026-06-01T00:00:00Z");
const DAY = 86_400_000;

const USER = {
    id: "u1",
    email: "u1@x.io",
    role: "USER",
    givenName: "Ada",
    familyName: "Lovelace",
    picture: null,
    emailVerified: true,
};
const CLIENT = {
    id: "row-1",
    clientId: "public-1",
    allowedScopes: "openid profile",
    accessTokenLifetimeSeconds: null,
    refreshTokenLifetimeSeconds: null,
    offlineAccessRequired: false,
    refreshRotationEnabled: true,
    application: { name: "system" },
};

function storedRefresh(o: Record<string, unknown> = {}) {
    return {
        id: "rt-1",
        tokenHash: sha("raw-refresh"),
        userId: "u1",
        oauthClientId: "row-1",
        family: "fam-1",
        revokedAt: null,
        expiresAt: new Date(NOW.getTime() + DAY),
        absoluteExpiresAt: new Date(NOW.getTime() + 20 * DAY),
        ipAddress: "198.51.100.4",
        userAgent: "orig-ua",
        user: USER,
        oauthClient: CLIENT,
        ...o,
    };
}

let pipe: { setex: ReturnType<typeof vi.fn>; exec: ReturnType<typeof vi.fn> };

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout"] });
    vi.setSystemTime(NOW);
    pipe = { setex: vi.fn(), exec: vi.fn() };
    r.pipeline.mockReturnValue(pipe);
    r.get.mockResolvedValue(null);
    r.set.mockResolvedValue("OK");
    p.$transaction.mockImplementation((fn: any) => fn(p));
    p.accessToken.findMany.mockResolvedValue([]);
    (keyService.getActiveKey as any).mockResolvedValue({
        kid: "kid-1",
        decryptedPrivateKey: KEYS.main.privateKey,
        publicKey: KEYS.main.publicKey,
    });
    (keyService.getKeyByKid as any).mockResolvedValue({
        kid: "kid-1",
        publicKey: KEYS.main.publicKey,
        algorithm: "RS256",
        clientId: "public-1",
    });
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("blacklistService", () => {
    it("is blacklisted on a Redis hit without consulting Postgres", async () => {
        r.get.mockResolvedValueOnce("1");
        expect(await blacklistService.isBlacklisted("h")).toBe(true);
        expect(r.get).toHaveBeenCalledWith("blacklist:h");
        expect(p.tokenBlacklist.findUnique).not.toHaveBeenCalled();
    });

    it("falls back to Postgres after a Redis flush and re-populates the cache for 24h", async () => {
        p.tokenBlacklist.findUnique.mockResolvedValueOnce({ tokenHash: "h" });
        expect(await blacklistService.isBlacklisted("h")).toBe(true);
        expect(p.tokenBlacklist.findUnique).toHaveBeenCalledWith({ where: { tokenHash: "h" } });
        expect(r.setex).toHaveBeenCalledWith("blacklist:h", 86400, "1");
    });

    it("is not blacklisted when neither store has it", async () => {
        p.tokenBlacklist.findUnique.mockResolvedValueOnce(null);
        expect(await blacklistService.isBlacklisted("h")).toBe(false);
        expect(r.setex).not.toHaveBeenCalled();
    });

    it("add writes to both Redis and Postgres", async () => {
        await blacklistService.add("h", "REFRESH");
        expect(r.setex).toHaveBeenCalledWith("blacklist:h", 86400, "1");
        expect(p.tokenBlacklist.upsert).toHaveBeenCalledWith({
            where: { tokenHash: "h" },
            create: { tokenHash: "h", tokenType: "REFRESH" },
            update: { revokedAt: NOW },
        });
    });
});

describe("tokenService.parseExpiry / hash", () => {
    it("parses s/m/h/d durations", () => {
        expect(tokenService.parseExpiry("45s")).toBe(45);
        expect(tokenService.parseExpiry("15m")).toBe(900);
        expect(tokenService.parseExpiry("2h")).toBe(7200);
        expect(tokenService.parseExpiry("7d")).toBe(604800);
    });

    it("rejects malformed durations with a 500", () => {
        for (const bad of ["15", "1w", "m15", "1.5h", ""]) {
            expect(() => tokenService.parseExpiry(bad)).toThrow(
                expect.objectContaining({ statusCode: 500, code: "invalid_expiry" })
            );
        }
    });

    it("hash is hex SHA-256", () => {
        expect(tokenService.hash("abc")).toBe(sha("abc"));
    });
});

describe("tokenService.IssueTokenSet", () => {
    const base = {
        userId: "u1",
        oauthClientId: "row-1",
        publicClientId: "public-1",
        scope: "openid",
        role: "USER",
        email: "u1@x.io",
        emailVerified: true,
    };

    it("honours per-client access/refresh lifetimes and records the device on the new refresh-token family", async () => {
        const set = await tokenService.IssueTokenSet({
            ...base,
            accessTokenLifetimeSeconds: 120,
            refreshTokenLifetimeSeconds: 3600,
            ip: "203.0.113.1",
            userAgent: "ua",
        });

        expect(set.expiresIn).toBe(120);
        const claims = jwt.verify(set.accessToken, KEYS.main.publicKey) as any;
        expect(claims.exp - claims.iat).toBe(120);
        const { data } = p.refreshToken.create.mock.calls[0][0];
        expect(data.tokenHash).toBe(sha(set.refreshToken!));
        expect(data.expiresAt).toEqual(new Date(NOW.getTime() + 3600 * 1000));
        expect(data.absoluteExpiresAt).toEqual(new Date(NOW.getTime() + 30 * DAY));
        expect(data.family).toMatch(/^[0-9a-f-]{36}$/);
        expect(data).toMatchObject({
            ipAddress: "203.0.113.1",
            userAgent: "ua",
            oauthClientId: "row-1",
            userId: "u1",
            scope: "openid",
        });
        expect(p.accessToken.create.mock.calls[0][0].data.expiresAt).toEqual(new Date(NOW.getTime() + 120 * 1000));
    });

    it("rejects and persists nothing when the active key's private key is unusable", async () => {
        (keyService.getActiveKey as any).mockResolvedValue({ kid: "kid-1", decryptedPrivateKey: "not a pem" });
        await expect(tokenService.IssueTokenSet(base)).rejects.toThrow();
        expect(p.accessToken.create).not.toHaveBeenCalled();
        expect(p.refreshToken.create).not.toHaveBeenCalled();
    });
});

describe("tokenService.IssueDirectLoginTokenSet", () => {
    it("issues an RS256 dashboard access token with the fixed dashboard scope and stores both token hashes", async () => {
        const set = await tokenService.IssueDirectLoginTokenSet({
            userId: "u1",
            oauthClientId: "sys-row",
            publicClientId: "sys-public",
            role: "ADMIN",
            email: "a@x.io",
        });

        const decoded = jwt.decode(set.accessToken, { complete: true }) as any;
        expect(decoded.header).toMatchObject({ alg: "RS256", kid: "kid-1" });
        const claims = jwt.verify(set.accessToken, KEYS.main.publicKey) as any;
        expect(claims).toMatchObject({
            sub: "u1",
            clientId: "sys-public",
            aud: "sys-public",
            iss: env.AUTH_SERVER_URL,
            scope: "openid profile email",
            role: "ADMIN",
        });
        expect(set).not.toHaveProperty("idToken");
        expect(set.tokenType).toBe("Bearer");
        expect(set.expiresIn).toBe(tokenService.parseExpiry(env.JWT_ACCESS_TOKEN_EXPIRY));
        expect(set.refreshToken).toMatch(/^[0-9a-f]{128}$/);
        expect(p.accessToken.create.mock.calls[0][0].data).toMatchObject({
            tokenHash: sha(set.accessToken),
            oauthClientId: "sys-row",
            scope: "openid profile email",
        });
        const rt = p.refreshToken.create.mock.calls[0][0].data;
        expect(rt.tokenHash).toBe(sha(set.refreshToken!));
        expect(rt.absoluteExpiresAt).toEqual(new Date(NOW.getTime() + 30 * DAY));
        expect(rt.expiresAt).toEqual(
            new Date(NOW.getTime() + tokenService.parseExpiry(env.JWT_REFRESH_TOKEN_EXPIRY) * 1000)
        );
    });

    it("rejects and persists nothing when the key is unusable", async () => {
        (keyService.getActiveKey as any).mockResolvedValue({ kid: "kid-1", decryptedPrivateKey: "garbage" });
        await expect(
            tokenService.IssueDirectLoginTokenSet({
                userId: "u1",
                oauthClientId: "s",
                publicClientId: "s",
                role: "USER",
                email: "e",
            })
        ).rejects.toThrow();
        expect(p.accessToken.create).not.toHaveBeenCalled();
    });
});

describe("tokenService.verifyAccessToken", () => {
    const sign = (payload: object, key = KEYS.main.privateKey, opts: jwt.SignOptions = {}) =>
        jwt.sign({ sub: "u1", clientId: "public-1", scope: "openid", role: "USER", ...payload }, key, {
            algorithm: "RS256",
            expiresIn: 600,
            keyid: "kid-1",
            ...opts,
        });

    it("accepts a valid token signed by the client's key", async () => {
        const payload = await tokenService.verifyAccessToken(sign({}));
        expect(payload).toMatchObject({ sub: "u1", clientId: "public-1" });
        expect(keyService.getKeyByKid).toHaveBeenCalledWith("kid-1");
    });

    it("rejects a blacklisted token before any signature work", async () => {
        const token = sign({});
        r.get.mockImplementation((k: string) => Promise.resolve(k === `blacklist:${sha(token)}` ? "1" : null));
        await expect(tokenService.verifyAccessToken(token)).rejects.toMatchObject({
            statusCode: 401,
            code: "token_revoked",
        });
        expect(keyService.getKeyByKid).not.toHaveBeenCalled();
    });

    it("rejects a value that is not a JWT", async () => {
        await expect(tokenService.verifyAccessToken("not-a-jwt")).rejects.toMatchObject({
            code: "invalid_token",
            message: "Invalid token format",
        });
    });

    it("rejects a JWT without a kid header", async () => {
        const token = jwt.sign({ sub: "u1" }, KEYS.main.privateKey, { algorithm: "RS256" });
        await expect(tokenService.verifyAccessToken(token)).rejects.toMatchObject({
            code: "invalid_token",
            message: "Token missing kid header",
        });
    });

    it("rejects a token whose kid belongs to a different client than its clientId claim", async () => {
        await expect(tokenService.verifyAccessToken(sign({ clientId: "attacker-client" }))).rejects.toMatchObject({
            statusCode: 401,
            code: "invalid_token",
        });
    });

    it("rejects a token signed with a different key (forged under a real kid)", async () => {
        await expect(tokenService.verifyAccessToken(sign({}, KEYS.other.privateKey))).rejects.toMatchObject({
            statusCode: 401,
            code: "invalid_token",
        });
    });

    it("rejects an HS256 token even if keyed with the public key (algorithm confusion)", async () => {
        const forged = jwt.sign({ sub: "u1", clientId: "public-1" }, "shared-secret", {
            algorithm: "HS256",
            keyid: "kid-1",
        });
        await expect(tokenService.verifyAccessToken(forged)).rejects.toMatchObject({ code: "invalid_token" });
    });

    it("reports an expired token as token_expired", async () => {
        const token = sign({}, KEYS.main.privateKey, { expiresIn: 60 });
        vi.setSystemTime(new Date(NOW.getTime() + 120_000));
        await expect(tokenService.verifyAccessToken(token)).rejects.toMatchObject({
            statusCode: 401,
            code: "token_expired",
        });
    });
});

describe("tokenService.rotateRefreshToken", () => {
    it("rejects an unknown refresh token", async () => {
        p.refreshToken.findUnique.mockResolvedValue(null);
        await expect(tokenService.rotateRefreshToken("nope")).rejects.toMatchObject({
            statusCode: 401,
            code: "invalid_grant",
            message: "Refresh token not found",
        });
        expect(p.refreshToken.findUnique).toHaveBeenCalledWith({
            where: { tokenHash: sha("nope") },
            include: { user: true, oauthClient: true },
        });
    });

    describe("client binding (RFC 6749 section 6)", () => {
        it("refuses a refresh token presented by a client it was not issued to, without rotating or revoking anything", async () => {
            p.refreshToken.findUnique.mockResolvedValue(storedRefresh());
            await expect(tokenService.rotateRefreshToken("raw-refresh", "another-client")).rejects.toMatchObject({
                statusCode: 400,
                code: "invalid_grant",
            });
            expect(p.$transaction).not.toHaveBeenCalled();
            expect(p.refreshToken.create).not.toHaveBeenCalled();
            expect(p.refreshToken.updateMany).not.toHaveBeenCalled();
            expect(p.accessToken.create).not.toHaveBeenCalled();
        });

        it("refuses it even when the issuing client has rotation disabled", async () => {
            p.refreshToken.findUnique.mockResolvedValue(
                storedRefresh({ oauthClient: { ...CLIENT, refreshRotationEnabled: false } })
            );
            await expect(tokenService.rotateRefreshToken("raw-refresh", "another-client")).rejects.toMatchObject({
                code: "invalid_grant",
            });
            expect(p.accessToken.create).not.toHaveBeenCalled();
        });

        it("accepts the token from the client it was issued to", async () => {
            p.refreshToken.findUnique.mockResolvedValue(
                storedRefresh({ oauthClient: { ...CLIENT, refreshRotationEnabled: false } })
            );
            await expect(tokenService.rotateRefreshToken("raw-refresh", "row-1")).resolves.toMatchObject({
                tokenType: "Bearer",
            });
        });
    });

    describe("client with rotation disabled", () => {
        const noRotate = { ...CLIENT, refreshRotationEnabled: false };

        it("re-uses the same refresh token: issues new access/id tokens without creating a refresh row", async () => {
            p.refreshToken.findUnique.mockResolvedValue(storedRefresh({ oauthClient: noRotate }));
            const set = await tokenService.rotateRefreshToken("raw-refresh");
            expect(set.refreshToken).toBe("raw-refresh");
            expect(set.idToken).toBeTruthy();
            expect(p.refreshToken.create).not.toHaveBeenCalled();
            expect(p.$transaction).not.toHaveBeenCalled();
            expect(p.accessToken.create).toHaveBeenCalledTimes(1);
        });

        it("a revoked token signals theft: the whole family is revoked and blacklisted", async () => {
            p.refreshToken.findUnique.mockResolvedValue(
                storedRefresh({ oauthClient: noRotate, revokedAt: new Date(NOW.getTime() - 1000) })
            );
            p.refreshToken.findMany.mockResolvedValue([{ tokenHash: "h1" }, { tokenHash: "h2" }]);

            await expect(tokenService.rotateRefreshToken("raw-refresh")).rejects.toMatchObject({
                code: "invalid_grant",
                message: expect.stringContaining("reuse detected"),
            });

            expect(p.refreshToken.findMany).toHaveBeenCalledWith({ where: { family: "fam-1", revokedAt: null } });
            expect(pipe.setex).toHaveBeenCalledWith("blacklist:h1", 86400, "1");
            expect(pipe.setex).toHaveBeenCalledWith("blacklist:h2", 86400, "1");
            expect(pipe.exec).toHaveBeenCalled();
            expect(p.refreshToken.updateMany).toHaveBeenCalledWith({
                where: { family: "fam-1" },
                data: { revokedAt: NOW },
            });
            expect(p.accessToken.create).not.toHaveBeenCalled();
        });

        it("rejects an expired token", async () => {
            p.refreshToken.findUnique.mockResolvedValue(
                storedRefresh({ oauthClient: noRotate, expiresAt: new Date(NOW.getTime() - 1) })
            );
            await expect(tokenService.rotateRefreshToken("raw-refresh")).rejects.toMatchObject({
                message: "Refresh token has expired",
            });
            expect(p.accessToken.create).not.toHaveBeenCalled();
        });
    });

    it("returns the cached result from a rotation that just completed, without a second rotation", async () => {
        p.refreshToken.findUnique.mockResolvedValue(storedRefresh());
        const cached = { accessToken: "a", refreshToken: "b", expiresIn: 1, tokenType: "Bearer", scope: "openid" };
        r.get.mockImplementation((k: string) =>
            Promise.resolve(k === `refresh_grace:${sha("raw-refresh")}` ? JSON.stringify(cached) : null)
        );
        expect(await tokenService.rotateRefreshToken("raw-refresh")).toEqual(cached);
        expect(r.set).not.toHaveBeenCalled();
        expect(p.$transaction).not.toHaveBeenCalled();
    });

    it("waits for a concurrent rotation holding the lock and returns its result", async () => {
        p.refreshToken.findUnique.mockResolvedValue(storedRefresh());
        r.set.mockResolvedValue(null);
        const winner = { accessToken: "a2", refreshToken: "b2", expiresIn: 1, tokenType: "Bearer", scope: "openid" };
        let polls = 0;
        r.get.mockImplementation((k: string) => {
            if (k !== `refresh_grace:${sha("raw-refresh")}`) return Promise.resolve(null);
            polls++;
            return Promise.resolve(polls >= 3 ? JSON.stringify(winner) : null);
        });

        const pending = tokenService.rotateRefreshToken("raw-refresh");
        await vi.advanceTimersByTimeAsync(500);
        expect(await pending).toEqual(winner);
        expect(r.set).toHaveBeenCalledWith(`refresh_lock:${sha("raw-refresh")}`, "1", "PX", 5000, "NX");
        expect(p.$transaction).not.toHaveBeenCalled();
        expect(r.del).not.toHaveBeenCalled();
    });

    it("if the lock holder never finishes, falls through to the normal path (detecting genuine reuse) without releasing a lock it doesn't hold", async () => {
        p.refreshToken.findUnique.mockResolvedValue(storedRefresh({ revokedAt: new Date(NOW.getTime() - 1) }));
        p.refreshToken.findMany.mockResolvedValue([]);
        r.set.mockResolvedValue(null);

        const pending = tokenService.rotateRefreshToken("raw-refresh");
        const assertion = expect(pending).rejects.toMatchObject({ message: expect.stringContaining("reuse detected") });
        await vi.advanceTimersByTimeAsync(2100);
        await assertion;
        expect(r.del).not.toHaveBeenCalled();
    });

    it("inside the transaction, a token deleted since the pre-check is rejected and the lock released", async () => {
        p.refreshToken.findUnique.mockResolvedValueOnce(storedRefresh()).mockResolvedValueOnce(null);
        await expect(tokenService.rotateRefreshToken("raw-refresh")).rejects.toMatchObject({
            message: "Refresh token not found",
        });
        expect(r.del).toHaveBeenCalledWith(`refresh_lock:${sha("raw-refresh")}`);
    });

    it("a revoked token whose rotation result was cached in the meantime returns that result (no false reuse)", async () => {
        p.refreshToken.findUnique.mockResolvedValue(storedRefresh({ revokedAt: new Date(NOW.getTime() - 1) }));
        const winner = { accessToken: "w", expiresIn: 1, tokenType: "Bearer", scope: "openid" };
        let graceReads = 0;
        r.get.mockImplementation((k: string) => {
            if (k !== `refresh_grace:${sha("raw-refresh")}`) return Promise.resolve(null);
            graceReads++;
            return Promise.resolve(graceReads >= 2 ? JSON.stringify(winner) : null);
        });
        expect(await tokenService.rotateRefreshToken("raw-refresh")).toEqual(winner);
        expect(p.refreshToken.updateMany).not.toHaveBeenCalled();
    });

    it("reuse of a revoked token revokes and blacklists the whole family, then rejects", async () => {
        p.refreshToken.findUnique.mockResolvedValue(storedRefresh({ revokedAt: new Date(NOW.getTime() - 1) }));
        p.refreshToken.findMany.mockResolvedValue([{ tokenHash: "h1" }, { tokenHash: "h2" }]);
        p.accessToken.findMany.mockResolvedValue([{ tokenHash: "at-1" }]);
        await expect(tokenService.rotateRefreshToken("raw-refresh")).rejects.toMatchObject({
            statusCode: 401,
            code: "invalid_grant",
            message: expect.stringContaining("reuse detected"),
        });
        // The access tokens this user holds for this client (possibly the thief's) stop working.
        expect(p.accessToken.findMany).toHaveBeenCalledWith({
            where: { userId: "u1", oauthClientId: "row-1", revokedAt: null, expiresAt: { gt: NOW } },
            select: { tokenHash: true },
        });
        expect(p.accessToken.updateMany).toHaveBeenCalledWith({
            where: { userId: "u1", oauthClientId: "row-1", revokedAt: null },
            data: { revokedAt: NOW },
        });
        expect(p.refreshToken.updateMany).toHaveBeenCalledWith({
            where: { family: "fam-1", revokedAt: null },
            data: { revokedAt: NOW },
        });
        expect(pipe.setex.mock.calls.map((c: any[]) => c[0])).toEqual([
            "blacklist:h1",
            "blacklist:h2",
            "blacklist:at-1",
        ]);
        expect(r.setex).not.toHaveBeenCalledWith(
            `refresh_grace:${sha("raw-refresh")}`,
            expect.anything(),
            expect.anything()
        );
        expect(r.del).toHaveBeenCalledWith(`refresh_lock:${sha("raw-refresh")}`);
    });

    it("rejects an expired token inside the transaction and writes nothing", async () => {
        p.refreshToken.findUnique.mockResolvedValue(storedRefresh({ expiresAt: new Date(NOW.getTime() - 1) }));
        await expect(tokenService.rotateRefreshToken("raw-refresh")).rejects.toMatchObject({
            message: "Refresh token has expired",
        });
        expect(p.refreshToken.update).not.toHaveBeenCalled();
        expect(p.refreshToken.create).not.toHaveBeenCalled();
    });

    it("rotates: revokes + blacklists the old token, keeps the family and absolute ceiling, carries the original device, caches the result for 10s", async () => {
        const stored = storedRefresh({
            oauthClient: { ...CLIENT, accessTokenLifetimeSeconds: 300, refreshTokenLifetimeSeconds: 7200 },
        });
        p.refreshToken.findUnique.mockResolvedValue(stored);

        const set = await tokenService.rotateRefreshToken("raw-refresh");

        expect(p.refreshToken.update).toHaveBeenCalledWith({
            where: { tokenHash: sha("raw-refresh") },
            data: { revokedAt: NOW },
        });
        expect(r.setex).toHaveBeenCalledWith(`blacklist:${sha("raw-refresh")}`, 86400, "1");
        const created = p.refreshToken.create.mock.calls[0][0].data;
        expect(created).toMatchObject({
            tokenHash: sha(set.refreshToken!),
            family: "fam-1",
            absoluteExpiresAt: stored.absoluteExpiresAt,
            expiresAt: new Date(NOW.getTime() + 7200 * 1000),
            ipAddress: "198.51.100.4",
            userAgent: "orig-ua",
        });
        expect(set.refreshToken).not.toBe("raw-refresh");
        expect(set.expiresIn).toBe(300);
        const id = jwt.verify(set.idToken!, KEYS.main.publicKey) as any;
        expect(id).toMatchObject({
            sub: "u1",
            email: "u1@x.io",
            name: "Ada Lovelace",
            aud: "public-1",
            email_verified: true,
        });
        expect(r.setex).toHaveBeenCalledWith(`refresh_grace:${sha("raw-refresh")}`, 10, JSON.stringify(set));
        expect(r.del).toHaveBeenCalledWith(`refresh_lock:${sha("raw-refresh")}`);
    });

    it("omits the id_token when the client's scope lacks openid, and the refresh token when offline_access is required but not granted", async () => {
        p.refreshToken.findUnique.mockResolvedValue(
            storedRefresh({
                user: { ...USER, givenName: null, familyName: null },
                oauthClient: { ...CLIENT, allowedScopes: "read", offlineAccessRequired: true },
            })
        );
        const set = await tokenService.rotateRefreshToken("raw-refresh");
        expect(set.idToken).toBeUndefined();
        expect(set.refreshToken).toBeUndefined();
        expect(p.refreshToken.create).not.toHaveBeenCalled();
        expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("[refresh-token-withheld]"));
    });

    describe("scope never widens on refresh", () => {
        const client = { ...CLIENT, allowedScopes: "openid profile email write" };

        it("issues the granted scope, not the client's full allowedScopes, and carries it to the new token", async () => {
            p.refreshToken.findUnique.mockResolvedValue(storedRefresh({ scope: "openid email", oauthClient: client }));
            const set = await tokenService.rotateRefreshToken("raw-refresh");
            expect(set.scope).toBe("openid email");
            expect(p.refreshToken.create.mock.calls[0][0].data.scope).toBe("openid email");
        });

        it("drops a granted scope the client is no longer allowed", async () => {
            p.refreshToken.findUnique.mockResolvedValue(
                storedRefresh({
                    scope: "openid email write",
                    oauthClient: { ...client, allowedScopes: "openid email" },
                })
            );
            const set = await tokenService.rotateRefreshToken("raw-refresh");
            expect(set.scope).toBe("openid email");
        });

        it("applies the same rule when rotation is disabled for the client", async () => {
            p.refreshToken.findUnique.mockResolvedValue(
                storedRefresh({ scope: "openid", oauthClient: { ...client, refreshRotationEnabled: false } })
            );
            const set = await tokenService.rotateRefreshToken("raw-refresh");
            expect(set.scope).toBe("openid");
        });

        it("falls back to allowedScopes only for a token issued before scopes were stored", () => {
            expect(tokenService.refreshScope({ scope: null, oauthClient: { allowedScopes: "openid profile" } })).toBe(
                "openid profile"
            );
        });
    });
});

describe("tokenService.rotateCookieRefreshToken", () => {
    const LOCK = `refresh_lock:${sha("raw-refresh")}`;
    const GRACE = `refresh_grace:${sha("raw-refresh")}`;
    const cookieStored = (o: Record<string, unknown> = {}) =>
        storedRefresh({ oauthClient: { ...CLIENT, application: { name: "system" } }, ...o });

    it("returns the cached rotation result for a concurrent duplicate request", async () => {
        const cached = {
            accessToken: "a",
            refreshToken: "b",
            expiresIn: 1,
            sub: "u1",
            clientId: "row-1",
            scope: "s",
            role: "USER",
        };
        r.get.mockImplementation((k: string) => Promise.resolve(k === GRACE ? JSON.stringify(cached) : null));
        expect(await tokenService.rotateCookieRefreshToken("raw-refresh")).toEqual(cached);
        expect(p.$transaction).not.toHaveBeenCalled();
    });

    it("waits for a lock holder and returns its result", async () => {
        r.set.mockResolvedValue(null);
        const winner = { accessToken: "a", refreshToken: "b" };
        let n = 0;
        r.get.mockImplementation((k: string) =>
            Promise.resolve(k === GRACE && ++n >= 2 ? JSON.stringify(winner) : null)
        );
        const pending = tokenService.rotateCookieRefreshToken("raw-refresh");
        await vi.advanceTimersByTimeAsync(300);
        expect(await pending).toEqual(winner);
        expect(p.$transaction).not.toHaveBeenCalled();
    });

    it("falls through after polling times out without releasing someone else's lock", async () => {
        r.set.mockResolvedValue(null);
        p.tokenBlacklist.findUnique.mockResolvedValue(null);
        p.refreshToken.findUnique.mockResolvedValue(null);
        const pending = tokenService.rotateCookieRefreshToken("raw-refresh");
        const assertion = expect(pending).rejects.toMatchObject({ statusCode: 403, message: "Invalid refresh token" });
        await vi.advanceTimersByTimeAsync(2100);
        await assertion;
        expect(r.del).not.toHaveBeenCalled();
    });

    it("rejects a blacklisted token with 403", async () => {
        p.refreshToken.findUnique.mockResolvedValue(cookieStored());
        p.tokenBlacklist.findUnique.mockResolvedValue({ tokenHash: sha("raw-refresh") });
        await expect(tokenService.rotateCookieRefreshToken("raw-refresh")).rejects.toMatchObject({
            statusCode: 403,
            code: "invalid_grant",
            message: "Refresh token has been revoked",
        });
        expect(r.del).toHaveBeenCalledWith(LOCK);
    });

    it("rejects an unknown token with 403", async () => {
        p.tokenBlacklist.findUnique.mockResolvedValue(null);
        p.refreshToken.findUnique.mockResolvedValue(null);
        await expect(tokenService.rotateCookieRefreshToken("raw-refresh")).rejects.toMatchObject({
            statusCode: 403,
            message: "Invalid refresh token",
        });
    });

    it("refuses refresh tokens belonging to a third-party (non-system) application", async () => {
        p.tokenBlacklist.findUnique.mockResolvedValue(null);
        p.refreshToken.findUnique.mockResolvedValue(
            cookieStored({ oauthClient: { ...CLIENT, application: { name: "Acme" } } })
        );
        await expect(tokenService.rotateCookieRefreshToken("raw-refresh")).rejects.toMatchObject({
            statusCode: 403,
            message: "This endpoint is only for internal apps",
        });
        expect(p.refreshToken.update).not.toHaveBeenCalled();
    });

    it("returns a just-cached result when the token was revoked by a concurrent winner", async () => {
        p.tokenBlacklist.findUnique.mockResolvedValue(null);
        p.refreshToken.findUnique.mockResolvedValue(cookieStored({ revokedAt: new Date(NOW.getTime() - 1) }));
        const winner = { accessToken: "w" };
        let n = 0;
        r.get.mockImplementation((k: string) =>
            Promise.resolve(k === GRACE && ++n >= 2 ? JSON.stringify(winner) : null)
        );
        expect(await tokenService.rotateCookieRefreshToken("raw-refresh")).toEqual(winner);
        expect(auditService.logTokenReuseDetected).not.toHaveBeenCalled();
    });

    it("reuse: revokes the family and the user's access tokens, blacklists the family, audits, and rejects", async () => {
        p.tokenBlacklist.findUnique.mockResolvedValue(null);
        p.refreshToken.findUnique.mockResolvedValue(cookieStored({ revokedAt: new Date(NOW.getTime() - 1) }));
        p.refreshToken.findMany.mockResolvedValue([{ tokenHash: "h1" }]);
        p.accessToken.findMany.mockResolvedValue([{ tokenHash: "at-live" }]);

        await expect(tokenService.rotateCookieRefreshToken("raw-refresh", "203.0.113.9", "ua")).rejects.toMatchObject({
            statusCode: 401,
            message: "Token reuse detected - all sessions revoked",
        });

        expect(p.refreshToken.updateMany).toHaveBeenCalledWith({
            where: { family: "fam-1", revokedAt: null },
            data: { revokedAt: NOW },
        });
        // Live access tokens are blacklisted (what verification checks), and only unrevoked rows
        // are stamped, so earlier revocation times are kept.
        expect(p.accessToken.findMany).toHaveBeenCalledWith({
            where: { userId: "u1", revokedAt: null, expiresAt: { gt: NOW } },
            select: { tokenHash: true },
        });
        expect(pipe.setex).toHaveBeenCalledWith("blacklist:at-live", 86400, "1");
        expect(p.accessToken.updateMany).toHaveBeenCalledWith({
            where: { userId: "u1", revokedAt: null },
            data: { revokedAt: NOW },
        });
        expect(pipe.setex).toHaveBeenCalledWith("blacklist:h1", 86400, "1");
        expect(auditService.logTokenReuseDetected).toHaveBeenCalledWith("u1", "203.0.113.9", "ua");
        expect(auditService.logTokenRefreshed).not.toHaveBeenCalled();
        expect(r.del).toHaveBeenCalledWith(LOCK);
    });

    it("rejects an expired token", async () => {
        p.tokenBlacklist.findUnique.mockResolvedValue(null);
        p.refreshToken.findUnique.mockResolvedValue(cookieStored({ expiresAt: new Date(NOW.getTime() - 1) }));
        await expect(tokenService.rotateCookieRefreshToken("raw-refresh")).rejects.toMatchObject({
            statusCode: 401,
            message: "Refresh token expired",
        });
    });

    it("enforces the absolute lifetime ceiling and counts the hit", async () => {
        p.tokenBlacklist.findUnique.mockResolvedValue(null);
        p.refreshToken.findUnique.mockResolvedValue(cookieStored({ absoluteExpiresAt: new Date(NOW.getTime() - 1) }));
        await expect(tokenService.rotateCookieRefreshToken("raw-refresh")).rejects.toMatchObject({
            statusCode: 401,
            message: expect.stringContaining("absolute lifetime"),
        });
        expect(metricsService.incrementRefreshTokenAbsoluteCeilingHit).toHaveBeenCalledTimes(1);
        expect(p.refreshToken.update).not.toHaveBeenCalled();
    });

    it("rotates: revokes + blacklists the old token, mints a same-family successor, caches and audits the refresh", async () => {
        p.tokenBlacklist.findUnique.mockResolvedValue(null);
        const stored = cookieStored();
        p.refreshToken.findUnique.mockResolvedValue(stored);

        const out = await tokenService.rotateCookieRefreshToken("raw-refresh", "203.0.113.9", "ua");

        expect(p.refreshToken.update).toHaveBeenCalledWith({
            where: { tokenHash: sha("raw-refresh") },
            data: { revokedAt: NOW },
        });
        expect(r.setex).toHaveBeenCalledWith(`blacklist:${sha("raw-refresh")}`, 86400, "1");
        expect(p.refreshToken.create.mock.calls[0][0].data).toMatchObject({
            tokenHash: sha(out.refreshToken),
            family: "fam-1",
            absoluteExpiresAt: stored.absoluteExpiresAt,
            oauthClientId: "row-1",
            userId: "u1",
        });
        expect(p.accessToken.create.mock.calls[0][0].data).toMatchObject({
            tokenHash: sha(out.accessToken),
            scope: "openid profile email",
        });
        expect(out).toMatchObject({ sub: "u1", clientId: "row-1", scope: "openid profile email", role: "USER" });
        const claims = jwt.verify(out.accessToken, KEYS.main.publicKey) as any;
        expect(claims).toMatchObject({ sub: "u1", clientId: "public-1", scope: "openid profile email" });
        expect(r.setex).toHaveBeenCalledWith(GRACE, 10, JSON.stringify(out));
        expect(auditService.logTokenRefreshed).toHaveBeenCalledWith("u1", "row-1", "203.0.113.9", "ua");
        expect(r.del).toHaveBeenCalledWith(LOCK);
    });
});

describe("tokenService revocation helpers", () => {
    it("revokeToken (access) blacklists in Redis and Postgres and marks the row revoked", async () => {
        p.accessToken.findUnique.mockResolvedValue({ userId: "u1", oauthClientId: "row-1" });
        const out = await tokenService.revokeToken("at", "ACCESS", "u1");
        expect(out).toEqual({ userId: "u1", oauthClientId: "row-1" });
        expect(p.accessToken.findUnique).toHaveBeenCalledWith({ where: { tokenHash: sha("at") } });
        expect(r.setex).toHaveBeenCalledWith(`blacklist:${sha("at")}`, 86400, "1");
        expect(p.tokenBlacklist.upsert).toHaveBeenCalledWith({
            where: { tokenHash: sha("at") },
            create: { tokenHash: sha("at"), tokenType: "ACCESS" },
            update: { revokedAt: NOW },
        });
        expect(p.accessToken.update).toHaveBeenCalledWith({
            where: { tokenHash: sha("at") },
            data: { revokedAt: NOW },
        });
        expect(p.refreshToken.update).not.toHaveBeenCalled();
    });

    it("revokeToken is a silent no-op for unknown tokens and for tokens owned by someone else", async () => {
        p.accessToken.findUnique.mockResolvedValueOnce(null);
        expect(await tokenService.revokeToken("x", "ACCESS", "u1")).toBeNull();
        p.accessToken.findUnique.mockResolvedValueOnce({ userId: "victim", oauthClientId: "row-1" });
        expect(await tokenService.revokeToken("x", "ACCESS", "u1")).toBeNull();
        expect(r.setex).not.toHaveBeenCalled();
        expect(p.accessToken.update).not.toHaveBeenCalled();
    });

    it("revokeToken without a requesting user (cookie logout) revokes regardless of owner", async () => {
        p.refreshToken.findUnique.mockResolvedValue({ userId: "u9", oauthClientId: "row-1" });
        expect(await tokenService.revokeToken("rt", "REFRESH")).toEqual({ userId: "u9", oauthClientId: "row-1" });
        expect(p.refreshToken.update).toHaveBeenCalledWith({
            where: { tokenHash: sha("rt") },
            data: { revokedAt: NOW },
        });
    });

    it("revokeAllUserTokens blacklists every access token and live refresh token and revokes the refresh rows", async () => {
        p.accessToken.findMany.mockResolvedValue([{ tokenHash: "a1" }, { tokenHash: "a2" }]);
        p.refreshToken.findMany.mockResolvedValue([{ tokenHash: "r1" }]);
        p.refreshToken.updateMany.mockResolvedValue({ count: 1 });
        expect(await tokenService.revokeAllUserTokens("u1")).toEqual({
            refreshTokensRevoked: 1,
            accessTokensBlacklisted: 2,
        });
        expect(pipe.setex.mock.calls.map((c: any[]) => c[0])).toEqual(["blacklist:a1", "blacklist:a2", "blacklist:r1"]);
        expect(p.refreshToken.updateMany).toHaveBeenCalledWith({
            where: { userId: "u1", revokedAt: null },
            data: { revokedAt: NOW },
        });
    });

    it("revokeSessionById 404s for an unknown session, another client's session, or an already-revoked one", async () => {
        for (const row of [
            null,
            { id: "rt-1", oauthClientId: "other", revokedAt: null },
            { id: "rt-1", oauthClientId: "row-1", revokedAt: NOW },
        ]) {
            p.refreshToken.findUnique.mockResolvedValueOnce(row);
            await expect(tokenService.revokeSessionById("rt-1", "row-1")).rejects.toMatchObject({
                statusCode: 404,
                code: "session_not_found",
            });
        }
        expect(p.refreshToken.update).not.toHaveBeenCalled();
        expect(r.setex).not.toHaveBeenCalled();
    });

    it("revokeSessionById blacklists and revokes this client's live session", async () => {
        p.refreshToken.findUnique.mockResolvedValue({
            id: "rt-1",
            oauthClientId: "row-1",
            revokedAt: null,
            tokenHash: "th",
            userId: "u5",
        });
        expect(await tokenService.revokeSessionById("rt-1", "row-1")).toEqual({ userId: "u5" });
        expect(p.refreshToken.findUnique).toHaveBeenCalledWith({ where: { id: "rt-1" } });
        expect(r.setex).toHaveBeenCalledWith("blacklist:th", 86400, "1");
        expect(p.refreshToken.update).toHaveBeenCalledWith({ where: { id: "rt-1" }, data: { revokedAt: NOW } });
    });

    it("revokeAllUserTokensForClient only touches that user's tokens for that client", async () => {
        p.accessToken.findMany.mockResolvedValue([{ tokenHash: "a1" }]);
        p.refreshToken.findMany.mockResolvedValue([{ tokenHash: "r1" }]);
        await tokenService.revokeAllUserTokensForClient("u1", "row-1");
        expect(p.accessToken.findMany).toHaveBeenCalledWith({ where: { userId: "u1", oauthClientId: "row-1" } });
        expect(p.refreshToken.findMany).toHaveBeenCalledWith({
            where: { userId: "u1", oauthClientId: "row-1", revokedAt: null },
        });
        expect(pipe.setex.mock.calls.map((c: any[]) => c[0])).toEqual(["blacklist:a1", "blacklist:r1"]);
        expect(p.refreshToken.updateMany).toHaveBeenCalledWith({
            where: { userId: "u1", oauthClientId: "row-1" },
            data: { revokedAt: NOW },
        });
    });

    it("revokeAllUserTokensForApplication revokes the user's tokens on every client of the application", async () => {
        p.oAuthClient.findMany.mockResolvedValue([{ id: "web" }, { id: "ios" }]);
        p.accessToken.findMany.mockResolvedValue([]);
        p.refreshToken.findMany.mockResolvedValue([]);
        await tokenService.revokeAllUserTokensForApplication("u1", "app-1");
        expect(p.oAuthClient.findMany).toHaveBeenCalledWith({
            where: { applicationId: "app-1" },
            select: { id: true },
        });
        expect(p.refreshToken.updateMany.mock.calls.map((c: any[]) => c[0].where)).toEqual([
            { userId: "u1", oauthClientId: "web" },
            { userId: "u1", oauthClientId: "ios" },
        ]);
    });
});
