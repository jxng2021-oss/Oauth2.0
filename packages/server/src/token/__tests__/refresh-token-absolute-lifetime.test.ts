import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding RTOK-08 / Ticket SEC-042
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, RefreshToken only had a single rolling `expiresAt`, reset to
 * now + refreshExpiresIn on every rotation — a continuously-rotated token (legitimate, or a
 * persistently-reused stolen one) could extend a session indefinitely with no hard ceiling. This
 * suite drives the ticket's own required test: a token whose rolling `expiresAt` is still valid
 * but whose new `absoluteExpiresAt` has passed is rejected on rotation, for both the JSON/API
 * path (rotateRefreshToken) and the cookie-based path (rotateCookieRefreshToken) — plus
 * confirming a fresh token's absoluteExpiresAt is set ~30 days out at initial issuance, and that
 * rotation never resets/extends it (unlike the rolling expiresAt).
 */

const { privateKey, publicKey } = vi.hoisted(() => {
    const crypto = require("crypto");
    return crypto.generateKeyPairSync("rsa", {
        modulusLength: 2048,
        publicKeyEncoding: { type: "spki", format: "pem" },
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
});

vi.mock("../../keys/key.service.js", () => ({
    keyService: {
        getActiveKey: vi.fn().mockResolvedValue({ kid: "test-kid-1", decryptedPrivateKey: privateKey, publicKey }),
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logTokenRefreshed: vi.fn(), logTokenReuseDetected: vi.fn() },
}));

const { incrementRefreshTokenAbsoluteCeilingHit } = vi.hoisted(() => ({
    incrementRefreshTokenAbsoluteCeilingHit: vi.fn(),
}));

vi.mock("../../metrics/metrics.service.js", () => ({
    metricsService: { incrementRefreshTokenAbsoluteCeilingHit },
}));

const USER_ID = "user-1";
const OAUTH_CLIENT_ID = "oauth-client-row-1";
const PUBLIC_CLIENT_ID = "public-client-1";
const SYSTEM_OAUTH_CLIENT_ID = "system-oauth-client-row-1";

const USER = {
    id: USER_ID,
    email: "user@example.com",
    role: "USER",
    givenName: "Ada",
    familyName: "Lovelace",
    picture: null,
    emailVerified: true,
};
const OAUTH_CLIENT = {
    id: OAUTH_CLIENT_ID,
    clientId: PUBLIC_CLIENT_ID,
    allowedScopes: "openid profile",
    accessTokenLifetimeSeconds: null,
    refreshTokenLifetimeSeconds: null,
    offlineAccessRequired: false,
    refreshRotationEnabled: true,
};
const SYSTEM_OAUTH_CLIENT = {
    id: SYSTEM_OAUTH_CLIENT_ID,
    clientId: "system-public-client",
    allowedScopes: "openid profile",
    application: { name: "system" },
};

let refreshTokens: Map<string, any>;
let refreshTokenCreates: any[];

function hashToken(v: string): string {
    return require("crypto").createHash("sha256").update(v).digest("hex");
}

function buildPrismaOps() {
    const refreshToken = {
        findUnique: vi.fn(({ where: { tokenHash } }: any) => {
            const row = refreshTokens.get(tokenHash);
            if (!row) return Promise.resolve(null);
            const oauthClient = row.oauthClientId === SYSTEM_OAUTH_CLIENT_ID ? SYSTEM_OAUTH_CLIENT : OAUTH_CLIENT;
            return Promise.resolve({ ...row, user: USER, oauthClient });
        }),
        update: vi.fn(({ where: { tokenHash }, data }: any) => {
            const row = refreshTokens.get(tokenHash);
            Object.assign(row, data);
            return Promise.resolve(row);
        }),
        updateMany: vi.fn(({ where, data }: any) => {
            let count = 0;
            for (const row of refreshTokens.values()) {
                if (row.family === where.family) {
                    Object.assign(row, data);
                    count++;
                }
            }
            return Promise.resolve({ count });
        }),
        findMany: vi.fn(({ where }: any) =>
            Promise.resolve([...refreshTokens.values()].filter((r) => r.family === where.family))
        ),
        create: vi.fn(({ data }: any) => {
            const row = { ...data, revokedAt: null };
            refreshTokens.set(data.tokenHash, row);
            refreshTokenCreates.push(row);
            return Promise.resolve(row);
        }),
    };

    const accessToken = {
        create: vi.fn(() => Promise.resolve({})),
        updateMany: vi.fn(() => Promise.resolve({ count: 0 })),
    };
    const tokenBlacklist = { findUnique: vi.fn(() => Promise.resolve(null)) };

    return { refreshToken, accessToken, tokenBlacklist };
}

vi.mock("../../lib/prisma.js", () => {
    const ops = buildPrismaOps();
    return {
        prisma: {
            ...ops,
            $transaction: vi.fn(async (cb: any) => cb(ops)),
        },
    };
});

const redisStore = new Map<string, string>();

vi.mock("../../lib/redis.js", () => ({
    redis: {
        get: vi.fn((key: string) => Promise.resolve(redisStore.get(key) ?? null)),
        set: vi.fn((key: string, value: string, ...args: any[]) => {
            if (args.includes("NX") && redisStore.has(key)) return Promise.resolve(null);
            redisStore.set(key, value);
            return Promise.resolve("OK");
        }),
        setex: vi.fn((key: string, _ttl: number, value: string) => {
            redisStore.set(key, value);
            return Promise.resolve("OK");
        }),
        del: vi.fn((key: string) => {
            redisStore.delete(key);
            return Promise.resolve(1);
        }),
        pipeline: vi.fn(() => {
            const ops: Array<() => void> = [];
            const p = {
                setex: (key: string, _ttl: number, value: string) => {
                    ops.push(() => redisStore.set(key, value));
                    return p;
                },
                exec: () => {
                    ops.forEach((op) => op());
                    return Promise.resolve([]);
                },
            };
            return p;
        }),
    },
}));

import { tokenService } from "../token.service.js";

const RAW_TOKEN = "raw-refresh-token-value";
const FAMILY = "family-1";

describe("Refresh-token absolute-lifetime ceiling, independent of rotation activity (SEC-042 / RTOK-08)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        redisStore.clear();
        refreshTokens = new Map();
        refreshTokenCreates = [];
    });

    it("ticket's required test (JSON path): a token past its absoluteExpiresAt is rejected even though expiresAt is still valid", async () => {
        refreshTokens.set(hashToken(RAW_TOKEN), {
            tokenHash: hashToken(RAW_TOKEN),
            oauthClientId: OAUTH_CLIENT_ID,
            userId: USER_ID,
            family: FAMILY,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000), // rolling expiry: still 1h away
            absoluteExpiresAt: new Date(Date.now() - 1000), // absolute ceiling: already passed
            revokedAt: null,
        });

        await expect(tokenService.rotateRefreshToken(RAW_TOKEN)).rejects.toMatchObject({
            statusCode: 401,
            code: "invalid_grant",
        });

        expect(refreshTokenCreates).toHaveLength(0);
        expect(incrementRefreshTokenAbsoluteCeilingHit).toHaveBeenCalledTimes(1);
    });

    it("the required test's counterpart (cookie path): same rejection for rotateCookieRefreshToken", async () => {
        refreshTokens.set(hashToken(RAW_TOKEN), {
            tokenHash: hashToken(RAW_TOKEN),
            oauthClientId: SYSTEM_OAUTH_CLIENT_ID,
            userId: USER_ID,
            family: FAMILY,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
            absoluteExpiresAt: new Date(Date.now() - 1000),
            revokedAt: null,
        });

        await expect(tokenService.rotateCookieRefreshToken(RAW_TOKEN)).rejects.toMatchObject({
            statusCode: 401,
            code: "invalid_grant",
        });

        expect(refreshTokenCreates).toHaveLength(0);
        expect(incrementRefreshTokenAbsoluteCeilingHit).toHaveBeenCalledTimes(1);
    });

    it("a token still within its absolute window rotates normally and carries the SAME absoluteExpiresAt forward unchanged", async () => {
        const originalAbsoluteExpiry = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000); // 15 days out

        refreshTokens.set(hashToken(RAW_TOKEN), {
            tokenHash: hashToken(RAW_TOKEN),
            oauthClientId: OAUTH_CLIENT_ID,
            userId: USER_ID,
            family: FAMILY,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
            absoluteExpiresAt: originalAbsoluteExpiry,
            revokedAt: null,
        });

        await tokenService.rotateRefreshToken(RAW_TOKEN);

        expect(refreshTokenCreates).toHaveLength(1);
        // The new row's absoluteExpiresAt is IDENTICAL to the original — rotation never resets
        // or extends it, unlike the rolling expiresAt.
        expect(refreshTokenCreates[0].absoluteExpiresAt).toBe(originalAbsoluteExpiry);
        expect(incrementRefreshTokenAbsoluteCeilingHit).not.toHaveBeenCalled();
    });

    it("a freshly-issued token (IssueTokenSet) gets an absoluteExpiresAt roughly 30 days out", async () => {
        const { prisma } = await import("../../lib/prisma.js");

        const before = Date.now();
        await tokenService.IssueTokenSet({
            userId: USER_ID,
            oauthClientId: OAUTH_CLIENT_ID,
            publicClientId: PUBLIC_CLIENT_ID,
            scope: "openid profile",
            role: "USER",
            email: "user@example.com",
            emailVerified: true,
        });
        const after = Date.now();

        expect(refreshTokenCreates).toHaveLength(1);
        const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
        const absoluteExpiresAt = refreshTokenCreates[0].absoluteExpiresAt.getTime();

        expect(absoluteExpiresAt).toBeGreaterThanOrEqual(before + THIRTY_DAYS_MS - 5000);
        expect(absoluteExpiresAt).toBeLessThanOrEqual(after + THIRTY_DAYS_MS + 5000);
    });
});
