import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding SESSION-03 / Ticket SEC-047
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, the internal-admin-initiated Application disable action
 * (internal-admin/applications.controller.ts's disable()) only flipped isActive:false — no
 * cascading token revocation, unlike the developer-initiated
 * applications/application.controller.ts::deactivate, which already correctly cascades into
 * tokenService.revokeAllTokensForClient. This suite covers tokenService.revokeAllTokensForClient
 * (now returning counts) and the new revokeAllTokensForApplication (aggregating across every
 * OAuthClient under an Application), driving the ticket's own required test at the token-service
 * layer against a real in-memory Redis + Prisma simulation: issue an access token, confirm it
 * verifies successfully, revoke via the Application-level cascade, then confirm the same token is
 * immediately rejected.
 */

const { privateKey, publicKey } = vi.hoisted(() => {
    const crypto = require("crypto");
    return crypto.generateKeyPairSync("rsa", {
        modulusLength: 2048,
        publicKeyEncoding: { type: "spki", format: "pem" },
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
});

const OAUTH_CLIENT_ID = "oauth-client-row-1";
const PUBLIC_CLIENT_ID = "public-client-1";
const APPLICATION_ID = "application-1";

let oauthClients: Array<{ id: string; applicationId: string; publicClientId: string }>;

// kid === internal oauthClientId, so getKeyByKid can look up which public clientId that
// internal client corresponds to — mirrors the real per-client-signing-key model closely enough
// for verifyAccessToken's own kid/clientId cross-check to behave realistically across multiple
// distinct clients in the same test.
vi.mock("../../keys/key.service.js", () => ({
    keyService: {
        getActiveKey: vi.fn((oauthClientId: string) =>
            Promise.resolve({ kid: oauthClientId, decryptedPrivateKey: privateKey, publicKey })
        ),
        getKeyByKid: vi.fn((kid: string) => {
            const client = oauthClients.find((c) => c.id === kid);
            return Promise.resolve({ kid, publicKey, algorithm: "RS256", clientId: client?.publicClientId ?? "" });
        }),
    },
}));

let accessTokens: Map<string, any>;
let refreshTokens: Map<string, any>;
let tokenBlacklist: Map<string, any>;

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        accessToken: {
            create: vi.fn(({ data }: any) => {
                accessTokens.set(data.tokenHash, { ...data, revokedAt: null });
                return Promise.resolve(data);
            }),
            findMany: vi.fn(({ where }: any) =>
                Promise.resolve(
                    [...accessTokens.values()].filter(
                        (t) =>
                            t.oauthClientId === where.oauthClientId &&
                            (where.revokedAt === undefined || t.revokedAt === where.revokedAt)
                    )
                )
            ),
            updateMany: vi.fn(({ where, data }: any) => {
                let count = 0;
                for (const t of accessTokens.values()) {
                    if (t.oauthClientId === where.oauthClientId && t.revokedAt === null) {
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
            findMany: vi.fn(({ where }: any) =>
                Promise.resolve(
                    [...refreshTokens.values()].filter(
                        (t) =>
                            t.oauthClientId === where.oauthClientId &&
                            (where.revokedAt === undefined || t.revokedAt === where.revokedAt)
                    )
                )
            ),
            updateMany: vi.fn(({ where, data }: any) => {
                let count = 0;
                for (const t of refreshTokens.values()) {
                    if (t.oauthClientId === where.oauthClientId && t.revokedAt === null) {
                        Object.assign(t, data);
                        count++;
                    }
                }
                return Promise.resolve({ count });
            }),
        },
        tokenBlacklist: {
            createMany: vi.fn(({ data }: any) => {
                for (const row of data) tokenBlacklist.set(row.tokenHash, row);
                return Promise.resolve({ count: data.length });
            }),
            findUnique: vi.fn(({ where }: any) => Promise.resolve(tokenBlacklist.get(where.tokenHash) ?? null)),
        },
        oAuthClient: {
            findMany: vi.fn(({ where }: any) =>
                Promise.resolve(
                    oauthClients.filter((c) => c.applicationId === where.applicationId).map((c) => ({ id: c.id }))
                )
            ),
        },
    },
}));

const redisStore = new Map<string, string>();

vi.mock("../../lib/redis.js", () => ({
    redis: {
        get: vi.fn((key: string) => Promise.resolve(redisStore.get(key) ?? null)),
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

describe("Cascading token revocation on Application deactivation (SEC-047 / SESSION-03)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        redisStore.clear();
        accessTokens = new Map();
        refreshTokens = new Map();
        tokenBlacklist = new Map();
        oauthClients = [{ id: OAUTH_CLIENT_ID, applicationId: APPLICATION_ID, publicClientId: PUBLIC_CLIENT_ID }];
    });

    it("ticket's required test: an access token issued under the Application is rejected immediately after Application-level revocation, despite not yet naturally expiring", async () => {
        const tokens = await tokenService.IssueTokenSet({
            userId: "user-1",
            oauthClientId: OAUTH_CLIENT_ID,
            publicClientId: PUBLIC_CLIENT_ID,
            scope: "openid profile",
            role: "USER",
            email: "user@example.com",
            emailVerified: true,
        });

        // Confirm it's genuinely valid before revocation.
        await expect(tokenService.verifyAccessToken(tokens.accessToken)).resolves.toMatchObject({ sub: "user-1" });

        await tokenService.revokeAllTokensForApplication(APPLICATION_ID);

        await expect(tokenService.verifyAccessToken(tokens.accessToken)).rejects.toMatchObject({
            statusCode: 401,
            code: "token_revoked",
        });
    });

    it("revokeAllTokensForApplication aggregates counts across every OAuthClient under the Application", async () => {
        const SECOND_CLIENT_ID = "oauth-client-row-2";
        oauthClients.push({ id: SECOND_CLIENT_ID, applicationId: APPLICATION_ID, publicClientId: "public-client-2" });

        await tokenService.IssueTokenSet({
            userId: "user-1",
            oauthClientId: OAUTH_CLIENT_ID,
            publicClientId: PUBLIC_CLIENT_ID,
            scope: "openid",
            role: "USER",
            email: "a@example.com",
            emailVerified: true,
        });
        await tokenService.IssueTokenSet({
            userId: "user-2",
            oauthClientId: SECOND_CLIENT_ID,
            publicClientId: "public-client-2",
            scope: "openid",
            role: "USER",
            email: "b@example.com",
            emailVerified: true,
        });

        const result = await tokenService.revokeAllTokensForApplication(APPLICATION_ID);

        expect(result.clientsAffected).toBe(2);
        expect(result.accessTokensBlacklisted).toBe(2);
        expect(result.refreshTokensRevoked).toBe(2);
    });

    it("a token under a DIFFERENT Application's client is unaffected", async () => {
        const OTHER_APPLICATION_ID = "application-2";
        const OTHER_CLIENT_ID = "oauth-client-row-other";
        oauthClients.push({
            id: OTHER_CLIENT_ID,
            applicationId: OTHER_APPLICATION_ID,
            publicClientId: "public-client-other",
        });

        const otherTokens = await tokenService.IssueTokenSet({
            userId: "user-3",
            oauthClientId: OTHER_CLIENT_ID,
            publicClientId: "public-client-other",
            scope: "openid",
            role: "USER",
            email: "c@example.com",
            emailVerified: true,
        });

        await tokenService.revokeAllTokensForApplication(APPLICATION_ID);

        await expect(tokenService.verifyAccessToken(otherTokens.accessToken)).resolves.toMatchObject({ sub: "user-3" });
    });
});
