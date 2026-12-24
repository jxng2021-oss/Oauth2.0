import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding SESSION-05 / Ticket SEC-051
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, the platform's primary self-service "I think I'm compromised" action
 * (session.controller.ts's revokeAllSessions) only revoked UserSession rows — a stolen refresh
 * token remained entirely unaffected and could keep silently minting fresh access tokens via
 * silent refresh. This suite drives the ticket's own required test against a real in-memory
 * Redis + Prisma simulation: issue a session and a refresh token for a user, call the shared
 * revocation primitive with the "revoke_all_sessions" trigger, then attempt to use the
 * pre-existing refresh token; assert rejection. Also confirms the unified audit event fires with
 * accurate counts, satisfying the ticket's own observability requirement.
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

const { logSecurityRevocationCascade } = vi.hoisted(() => ({
    logSecurityRevocationCascade: vi.fn(),
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logSecurityRevocationCascade, logTokenRefreshed: vi.fn(), logTokenReuseDetected: vi.fn() },
}));

const USER_ID = "user-1";
const OAUTH_CLIENT_ID = "oauth-client-row-1";
const PUBLIC_CLIENT_ID = "public-client-1";

let userSessions: Map<string, any>;
let accessTokens: Map<string, any>;
let refreshTokens: Map<string, any>;

function buildPrismaOps() {
    return {
        userSession: {
            updateMany: vi.fn(({ where, data }: any) => {
                let count = 0;
                for (const row of userSessions.values()) {
                    if (row.userId === where.userId && row.revokedAt === null) {
                        Object.assign(row, data);
                        count++;
                    }
                }
                return Promise.resolve({ count });
            }),
        },
        accessToken: {
            create: vi.fn(({ data }: any) => {
                accessTokens.set(data.tokenHash, { ...data, revokedAt: null });
                return Promise.resolve(data);
            }),
            findMany: vi.fn(({ where }: any) =>
                Promise.resolve([...accessTokens.values()].filter((t) => t.userId === where.userId))
            ),
            updateMany: vi.fn(({ where, data }: any) => {
                let count = 0;
                for (const t of accessTokens.values()) {
                    if (t.userId === where.userId && t.revokedAt === null) {
                        Object.assign(t, data);
                        count++;
                    }
                }
                return Promise.resolve({ count });
            }),
        },
        refreshToken: {
            create: vi.fn(({ data }: any) => {
                refreshTokens.set(data.tokenHash, { ...data, revokedAt: null });
                return Promise.resolve(data);
            }),
            findUnique: vi.fn(({ where: { tokenHash } }: any) => {
                const row = refreshTokens.get(tokenHash);
                return Promise.resolve(
                    row
                        ? {
                              ...row,
                              user: { role: "USER" },
                              oauthClient: {
                                  id: OAUTH_CLIENT_ID,
                                  clientId: PUBLIC_CLIENT_ID,
                                  allowedScopes: "openid",
                                  accessTokenLifetimeSeconds: null,
                                  refreshTokenLifetimeSeconds: null,
                                  refreshRotationEnabled: true,
                                  offlineAccessRequired: false,
                              },
                          }
                        : null
                );
            }),
            findMany: vi.fn(({ where }: any) =>
                Promise.resolve(
                    [...refreshTokens.values()].filter(
                        (t) =>
                            t.userId === where.userId &&
                            (where.revokedAt === undefined || t.revokedAt === where.revokedAt)
                    )
                )
            ),
            update: vi.fn(({ where: { tokenHash }, data }: any) => {
                const row = refreshTokens.get(tokenHash);
                if (row) Object.assign(row, data);
                return Promise.resolve(row ?? null);
            }),
            updateMany: vi.fn(({ where, data }: any) => {
                let count = 0;
                for (const t of refreshTokens.values()) {
                    const matchesUser = where.userId === undefined || t.userId === where.userId;
                    const matchesHash = where.tokenHash === undefined || t.tokenHash === where.tokenHash;
                    const matchesFamily = where.family === undefined || t.family === where.family;
                    const matchesRevoked = where.revokedAt === undefined || t.revokedAt === where.revokedAt;
                    if (matchesUser && matchesHash && matchesFamily && matchesRevoked) {
                        Object.assign(t, data);
                        count++;
                    }
                }
                return Promise.resolve({ count });
            }),
        },
        tokenBlacklist: {
            createMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
    };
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

import { securityRevocationService } from "../security-revocation.service.js";
import { tokenService } from "../../token/token.service.js";

describe("Shared revocation primitive: revoke_all_sessions also revokes refresh/access tokens (SEC-051 / SESSION-05)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        redisStore.clear();
        userSessions = new Map([["session-row-1", { id: "session-row-1", userId: USER_ID, revokedAt: null }]]);
        accessTokens = new Map();
        refreshTokens = new Map();
    });

    it("ticket's required test: issue a session and a refresh token, revoke all, then confirm the pre-existing refresh token is rejected on the next use", async () => {
        const tokens = await tokenService.IssueTokenSet({
            userId: USER_ID,
            oauthClientId: OAUTH_CLIENT_ID,
            publicClientId: PUBLIC_CLIENT_ID,
            scope: "openid",
            role: "USER",
            email: "user@example.com",
            emailVerified: true,
        });

        expect(refreshTokens.size).toBe(1);

        await securityRevocationService.revokeAllForUser(USER_ID, "revoke_all_sessions", "203.0.113.1", "test-agent");

        // The session was revoked too.
        expect(userSessions.get("session-row-1")!.revokedAt).not.toBeNull();

        // The refresh token is now revoked server-side; presenting it again is treated as reuse.
        await expect(tokenService.rotateRefreshToken(tokens.refreshToken!)).rejects.toMatchObject({
            statusCode: 401,
            code: "invalid_grant",
        });
    });

    it("logs a single unified SECURITY_REVOCATION_CASCADE audit event with accurate counts", async () => {
        await tokenService.IssueTokenSet({
            userId: USER_ID,
            oauthClientId: OAUTH_CLIENT_ID,
            publicClientId: PUBLIC_CLIENT_ID,
            scope: "openid",
            role: "USER",
            email: "user@example.com",
            emailVerified: true,
        });

        await securityRevocationService.revokeAllForUser(USER_ID, "revoke_all_sessions", "203.0.113.1", "test-agent");

        expect(logSecurityRevocationCascade).toHaveBeenCalledWith(
            USER_ID,
            "revoke_all_sessions",
            { sessionsRevoked: 1, refreshTokensRevoked: 1, accessTokensBlacklisted: 1 },
            "203.0.113.1",
            "test-agent"
        );
    });
});
