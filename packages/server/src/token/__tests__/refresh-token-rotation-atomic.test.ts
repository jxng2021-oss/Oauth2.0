import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding OAUTH-04 / Ticket SEC-041
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, rotateRefreshToken's revoke-old and issue-new steps were two separate,
 * non-transactional Prisma calls with no Redis lock — unlike rotateCookieRefreshToken, which
 * correctly uses prisma.$transaction plus a Redis lock and grace-period cache. Two concurrent
 * requests with the same valid refresh token could both pass validation before either write
 * landed, each minting its own new token/family fork. This suite drives the ticket's own
 * required test: fire two concurrent refresh-grant requests with the same valid refresh token,
 * assert deterministic single-winner behavior and no orphaned/duplicate token-family members —
 * against a real in-memory Redis (genuine SET NX mutual-exclusion + pipeline semantics) and a
 * real in-memory Prisma simulation (findUnique/update/create actually reading/writing shared
 * state, not bare stubbed return values), so this proves the actual locking/transaction
 * mechanism, not just that some function was called. It also confirms the new refresh token
 * preserves the original token's family — the old IssueTokenSet-based path always minted a
 * fresh random family on rotation, silently breaking family-based reuse-revocation.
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

const USER_ID = "user-1";
const OAUTH_CLIENT_ID = "oauth-client-row-1";
const PUBLIC_CLIENT_ID = "public-client-1";
const ORIGINAL_FAMILY = "family-original";

let refreshTokens: Map<string, any>;
let accessTokenCreates: any[];
let refreshTokenCreates: any[];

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

function hashToken(v: string): string {
    return require("crypto").createHash("sha256").update(v).digest("hex");
}

function buildPrismaOps() {
    const refreshToken = {
        findUnique: vi.fn(({ where: { tokenHash } }: any) => {
            const row = refreshTokens.get(tokenHash);
            return Promise.resolve(row ? { ...row, user: USER, oauthClient: OAUTH_CLIENT } : null);
        }),
        update: vi.fn(({ where: { tokenHash }, data }: any) => {
            const row = refreshTokens.get(tokenHash);
            Object.assign(row, data);
            return Promise.resolve(row);
        }),
        updateMany: vi.fn(({ where, data }: any) => {
            let count = 0;
            for (const row of refreshTokens.values()) {
                if (
                    row.family === where.family &&
                    (where.revokedAt === undefined || row.revokedAt === where.revokedAt)
                ) {
                    Object.assign(row, data);
                    count++;
                }
            }
            return Promise.resolve({ count });
        }),
        findMany: vi.fn(({ where }: any) => {
            return Promise.resolve([...refreshTokens.values()].filter((row) => row.family === where.family));
        }),
        create: vi.fn(({ data }: any) => {
            const row = { ...data, revokedAt: null };
            refreshTokens.set(data.tokenHash, row);
            refreshTokenCreates.push(row);
            return Promise.resolve(row);
        }),
    };

    const accessToken = {
        create: vi.fn(({ data }: any) => {
            accessTokenCreates.push(data);
            return Promise.resolve(data);
        }),
        findMany: vi.fn(() => Promise.resolve([])),
        updateMany: vi.fn(() => Promise.resolve({ count: 0 })),
    };

    return { refreshToken, accessToken };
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

// Real in-memory Redis simulation — genuine SET ... NX mutual exclusion and pipeline semantics,
// not a bare mocked return value, so the lock actually serializes the two concurrent callers.
const redisStore = new Map<string, string>();

vi.mock("../../lib/redis.js", () => ({
    redis: {
        get: vi.fn((key: string) => Promise.resolve(redisStore.get(key) ?? null)),
        set: vi.fn((key: string, value: string, ...args: any[]) => {
            if (args.includes("NX") && redisStore.has(key)) {
                return Promise.resolve(null);
            }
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

describe("JSON/API refresh-token rotation is transactional and lock-protected (SEC-041 / OAUTH-04)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        redisStore.clear();
        refreshTokens = new Map();
        accessTokenCreates = [];
        refreshTokenCreates = [];

        refreshTokens.set(hashToken(RAW_TOKEN), {
            tokenHash: hashToken(RAW_TOKEN),
            oauthClientId: OAUTH_CLIENT_ID,
            userId: USER_ID,
            family: ORIGINAL_FAMILY,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
            absoluteExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
            revokedAt: null,
            ipAddress: "203.0.113.5",
            userAgent: "test-agent",
        });
    });

    it("ticket's required test: two concurrent rotations of the same token produce a deterministic single winner, with no orphaned/duplicate family members", async () => {
        const [first, second] = await Promise.all([
            tokenService.rotateRefreshToken(RAW_TOKEN),
            tokenService.rotateRefreshToken(RAW_TOKEN),
        ]);

        // Both callers resolve to the identical winning result (one raced ahead and cached it
        // under the grace key; the other found that cached result rather than minting its own).
        expect(first.accessToken).toBe(second.accessToken);
        expect(first.refreshToken).toBe(second.refreshToken);

        // Exactly one new refresh-token row was created — no duplicate/orphaned family member.
        expect(refreshTokenCreates).toHaveLength(1);
        expect(accessTokenCreates).toHaveLength(1);

        // The old token is now revoked.
        expect(refreshTokens.get(hashToken(RAW_TOKEN)).revokedAt).not.toBeNull();
    }, 10000);

    it("the new refresh token preserves the original token's family (fixes a latent bug where rotation used to fork into a fresh random family)", async () => {
        await tokenService.rotateRefreshToken(RAW_TOKEN);

        expect(refreshTokenCreates).toHaveLength(1);
        expect(refreshTokenCreates[0].family).toBe(ORIGINAL_FAMILY);
    });

    it("a single (non-concurrent) rotation still succeeds normally and releases the lock", async () => {
        const result = await tokenService.rotateRefreshToken(RAW_TOKEN);

        expect(result.accessToken).toEqual(expect.any(String));
        expect(result.refreshToken).toEqual(expect.any(String));

        // Lock was released — a second, later (non-racing) rotation attempt against the NEW
        // token is not blocked by a stale lock.
        const secondRotation = await tokenService.rotateRefreshToken(result.refreshToken!);
        expect(secondRotation.accessToken).toEqual(expect.any(String));
    });

    it("reuse of an already-rotated token is still detected and revokes the whole family", async () => {
        await tokenService.rotateRefreshToken(RAW_TOKEN);

        // Simulate the short (10s) grace-cache window having expired — an immediate resubmission
        // within that window is deliberately treated as a benign concurrent retry (see the
        // "deterministic single winner" test above), not a replay; genuine reuse detection is
        // what fires once that window is gone.
        redisStore.delete(`refresh_grace:${hashToken(RAW_TOKEN)}`);

        // The original token is now revoked; presenting it again (grace window expired) is a
        // genuine replay.
        await expect(tokenService.rotateRefreshToken(RAW_TOKEN)).rejects.toMatchObject({
            statusCode: 401,
            code: "invalid_grant",
        });

        for (const row of refreshTokens.values()) {
            if (row.family === ORIGINAL_FAMILY) {
                expect(row.revokedAt).not.toBeNull();
            }
        }
    });

    it("the refreshRotationEnabled:false branch is unaffected — no lock/transaction involved, the same raw token is reused indefinitely", async () => {
        refreshTokens.get(hashToken(RAW_TOKEN)).oauthClientId = OAUTH_CLIENT_ID;
        const nonRotatingClient = { ...OAUTH_CLIENT, refreshRotationEnabled: false };

        // Swap in a non-rotating client for this one test by overriding findUnique's returned
        // oauthClient shape.
        const { prisma } = await import("../../lib/prisma.js");
        (prisma.refreshToken.findUnique as any).mockImplementation(({ where: { tokenHash } }: any) => {
            const row = refreshTokens.get(tokenHash);
            return Promise.resolve(row ? { ...row, user: USER, oauthClient: nonRotatingClient } : null);
        });

        const result = await tokenService.rotateRefreshToken(RAW_TOKEN);

        expect(result.refreshToken).toBe(RAW_TOKEN);
        expect(refreshTokenCreates).toHaveLength(0); // no new row — the same token is reused
        expect(refreshTokens.get(hashToken(RAW_TOKEN)).revokedAt).toBeNull(); // never revoked either
    });
});
