import { describe, it, expect, vi, beforeEach } from "vitest";
import crypto from "crypto";

/**
 * Regression coverage for Finding SESSION-04 / Ticket SEC-050
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, UserSession.sessionToken stored the raw crypto.randomBytes(32) value directly
 * — unlike SsoSession.browserToken, which was already correctly SHA-256 hashed — so a database-
 * read compromise would directly yield usable session cookie values. This suite covers, against
 * a real in-memory Prisma simulation (findUnique/create/update actually reading/writing shared
 * state, not bare stubbed return values): (1) new sessions are stored hashed, never the raw
 * value; (2) a legacy (pre-migration, raw-value) row continues to authenticate correctly during
 * the transition window via the dual-lookup fallback; (3) once no legacy rows remain, a direct
 * DB query shows no raw session-token values — only hashes; (4) the transition-window
 * observability metric distinguishes hashed vs. legacy lookups.
 */

const { incrementSessionTokenLookup } = vi.hoisted(() => ({
    incrementSessionTokenLookup: vi.fn(),
}));

vi.mock("../../metrics/metrics.service.js", () => ({
    metricsService: { incrementSessionTokenLookup, setActiveUsers: vi.fn() },
}));

let userSessions: Map<
    string,
    { id: string; userId: string; sessionToken: string; revokedAt: Date | null; expiresAt: Date; lastActiveAt: Date }
>;
let nextId = 0;

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        userSession: {
            create: vi.fn(({ data }: any) => {
                const row = { id: `session-row-${nextId++}`, revokedAt: null, ...data };
                userSessions.set(row.id, row);
                return Promise.resolve(row);
            }),
            findUnique: vi.fn(({ where }: any) => {
                if (where.id) {
                    const row = userSessions.get(where.id);
                    return Promise.resolve(row ?? null);
                }
                const row = [...userSessions.values()].find((s) => s.sessionToken === where.sessionToken);
                return Promise.resolve(row ?? null);
            }),
            findMany: vi.fn(() => Promise.resolve([...userSessions.values()])),
            update: vi.fn(({ where: { id }, data }: any) => {
                const row = userSessions.get(id);
                if (row) Object.assign(row, data);
                return Promise.resolve(row ?? null);
            }),
            updateMany: vi.fn(({ where, data }: any) => {
                let count = 0;
                for (const row of userSessions.values()) {
                    const matchesUser = where.userId === undefined || row.userId === where.userId;
                    const matchesId = where.id === undefined || row.id === where.id;
                    const matchesRevoked = where.revokedAt === undefined || row.revokedAt === where.revokedAt;
                    if (matchesUser && matchesId && matchesRevoked) {
                        Object.assign(row, data);
                        count++;
                    }
                }
                return Promise.resolve({ count });
            }),
        },
    },
}));

function sha256(value: string): string {
    return crypto.createHash("sha256").update(value).digest("hex");
}

import { sessionRepository } from "../session.repository.js";
import { sessionService } from "../session.service.js";

const USER_ID = "user-1";

describe("UserSession.sessionToken is hashed at rest, with legacy dual-lookup fallback (SEC-050 / SESSION-04)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        userSessions = new Map();
        nextId = 0;
    });

    it("a new session is stored hashed, never the raw value", async () => {
        const rawToken = "brand-new-raw-session-token";

        const row = await sessionRepository.create({
            userId: USER_ID,
            sessionToken: rawToken,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        });

        expect(row.sessionToken).not.toBe(rawToken);
        expect(row.sessionToken).toBe(sha256(rawToken));
    });

    it("a newly-created session authenticates correctly via validateSession (hash-based lookup)", async () => {
        const rawToken = "brand-new-raw-session-token";
        await sessionRepository.create({
            userId: USER_ID,
            sessionToken: rawToken,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        });

        const result = await sessionService.validateSession(rawToken);

        expect(result.isValid).toBe(true);
        expect(result.userId).toBe(USER_ID);
        expect(incrementSessionTokenLookup).toHaveBeenCalledWith("hashed");
    });

    it("ticket's required test: a legacy (pre-migration, raw-value) session continues to authenticate correctly during the transition window", async () => {
        const legacyRawToken = "legacy-unhashed-session-token";
        // Simulates a row written before this ticket shipped — the column holds the raw value
        // directly, exactly as every session did previously.
        userSessions.set("legacy-row", {
            id: "legacy-row",
            userId: USER_ID,
            sessionToken: legacyRawToken,
            revokedAt: null,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
            lastActiveAt: new Date(),
        });

        const result = await sessionService.validateSession(legacyRawToken);

        expect(result.isValid).toBe(true);
        expect(result.userId).toBe(USER_ID);
        expect(incrementSessionTokenLookup).toHaveBeenCalledWith("legacy");
    });

    it("once no legacy rows remain, a direct query shows no raw session-token values — only hashes", async () => {
        const rawTokenA = "token-a";
        const rawTokenB = "token-b";

        await sessionRepository.create({
            userId: "user-a",
            sessionToken: rawTokenA,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        });
        await sessionRepository.create({
            userId: "user-b",
            sessionToken: rawTokenB,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        });

        for (const row of userSessions.values()) {
            expect(row.sessionToken).not.toBe(rawTokenA);
            expect(row.sessionToken).not.toBe(rawTokenB);
            expect(row.sessionToken).toMatch(/^[a-f0-9]{64}$/); // a SHA-256 hex digest, not a raw token
        }
    });

    it("revokeSessionByToken (logout) resolves a legacy raw-value session correctly", async () => {
        const legacyRawToken = "legacy-logout-token";
        userSessions.set("legacy-row-2", {
            id: "legacy-row-2",
            userId: USER_ID,
            sessionToken: legacyRawToken,
            revokedAt: null,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
            lastActiveAt: new Date(),
        });

        await sessionRepository.revokeByToken(legacyRawToken);

        expect(userSessions.get("legacy-row-2")!.revokedAt).not.toBeNull();
    });

    it("getUserSessions correctly identifies the current session by id, not a direct token comparison (which would never match a hashed value)", async () => {
        const rawToken = "current-session-raw-token";
        await sessionRepository.create({
            userId: USER_ID,
            sessionToken: rawToken,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        });

        const sessions = await sessionService.getUserSessions(USER_ID, rawToken);

        expect(sessions).toHaveLength(1);
        expect(sessions[0].isCurrent).toBe(true);
    });
});
