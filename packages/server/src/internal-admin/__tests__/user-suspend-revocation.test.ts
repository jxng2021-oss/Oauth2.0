import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding SESSION-03 / Ticket SEC-049 (session-only revocation),
 * extended by Finding SESSION-05 / Ticket SEC-051 (session + refresh/access token revocation via
 * the shared securityRevocationService primitive)
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before SEC-049, internalAdminUsersService.suspend() only flipped User.isActive:false — an
 * operator had to remember to separately call the manual revokeSessions action to actually cut
 * off a suspended user's existing sessions. SEC-049 fixed that for sessions only; SEC-051
 * consolidated a shared "revoke everything" primitive and retrofitted suspend() to also revoke
 * refresh/access tokens, closing SEC-049's own previously-flagged residual gap. This suite drives
 * the ticket's own required test against a real in-memory prisma simulation (findUnique/
 * updateMany actually reading/writing shared state, not bare stubbed return values): suspend a
 * user with an active session, then confirm that session is immediately rejected by
 * sessionService.validateSession — the same check auth.middleware.ts's authenticate relies on.
 */

let userSessions: Map<
    string,
    { id: string; userId: string; sessionToken: string; revokedAt: Date | null; expiresAt: Date }
>;
let users: Map<string, { id: string; isActive: boolean }>;
let accessTokens: Map<string, any>;
let refreshTokens: Map<string, any>;

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        user: {
            update: vi.fn(({ where: { id }, data }: any) => {
                const user = users.get(id)!;
                Object.assign(user, data);
                return Promise.resolve({ ...user });
            }),
        },
        userSession: {
            findUnique: vi.fn(({ where: { sessionToken } }: any) => {
                const row = [...userSessions.values()].find((s) => s.sessionToken === sessionToken);
                return Promise.resolve(row ? { ...row } : null);
            }),
            update: vi.fn(({ where: { id }, data }: any) => {
                const row = userSessions.get(id);
                if (row) Object.assign(row, data);
                return Promise.resolve(row ? { ...row } : null);
            }),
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
            findMany: vi.fn(({ where }: any) =>
                Promise.resolve([...accessTokens.values()].filter((t) => t.userId === where.userId))
            ),
        },
        refreshToken: {
            findMany: vi.fn(({ where }: any) =>
                Promise.resolve(
                    [...refreshTokens.values()].filter(
                        (t) =>
                            t.userId === where.userId &&
                            (where.revokedAt === undefined || t.revokedAt === where.revokedAt)
                    )
                )
            ),
            updateMany: vi.fn(({ where, data }: any) => {
                let count = 0;
                for (const t of refreshTokens.values()) {
                    if (t.userId === where.userId && t.revokedAt === null) {
                        Object.assign(t, data);
                        count++;
                    }
                }
                return Promise.resolve({ count });
            }),
        },
    },
}));

vi.mock("../../lib/redis.js", () => ({
    redis: {
        pipeline: vi.fn(() => ({
            setex: vi.fn().mockReturnThis(),
            exec: vi.fn().mockResolvedValue([]),
        })),
    },
}));

import { internalAdminUsersService } from "../users.service.js";
import { sessionService } from "../../session/session.service.js";

const USER_ID = "user-1";
const SESSION_TOKEN = "session-token-value";

describe("Suspending a user cascades session revocation (SEC-049 / SESSION-03)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        users = new Map([[USER_ID, { id: USER_ID, isActive: true }]]);
        userSessions = new Map([
            [
                "session-row-1",
                {
                    id: "session-row-1",
                    userId: USER_ID,
                    sessionToken: SESSION_TOKEN,
                    revokedAt: null,
                    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
                },
            ],
        ]);
        accessTokens = new Map([["at-1", { tokenHash: "at-hash-1", userId: USER_ID }]]);
        refreshTokens = new Map([["rt-1", { tokenHash: "rt-hash-1", userId: USER_ID, revokedAt: null }]]);
    });

    it("ticket's required test: suspend a user with an active session, then confirm that session is immediately rejected", async () => {
        const before = await sessionService.validateSession(SESSION_TOKEN);
        expect(before.isValid).toBe(true);

        await internalAdminUsersService.suspend(USER_ID);

        const after = await sessionService.validateSession(SESSION_TOKEN);
        expect(after.isValid).toBe(false);
    });

    it("flips isActive:false and returns the counts of sessions and tokens revoked (SEC-051)", async () => {
        const result = await internalAdminUsersService.suspend(USER_ID);

        expect(result.user.isActive).toBe(false);
        expect(result.sessionsRevoked).toBe(1);
        expect(result.refreshTokensRevoked).toBe(1);
        expect(result.accessTokensBlacklisted).toBe(1);
    });

    it("a user with no active sessions is suspended cleanly with sessionsRevoked: 0", async () => {
        userSessions.clear();

        const result = await internalAdminUsersService.suspend(USER_ID);

        expect(result.user.isActive).toBe(false);
        expect(result.sessionsRevoked).toBe(0);
    });

    it("only the suspended user's sessions are revoked, not another user's", async () => {
        userSessions.set("session-row-2", {
            id: "session-row-2",
            userId: "user-2",
            sessionToken: "other-session-token",
            revokedAt: null,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        });

        await internalAdminUsersService.suspend(USER_ID);

        const otherUsersSession = await sessionService.validateSession("other-session-token");
        expect(otherUsersSession.isValid).toBe(true);
    });
});
