import { describe, it, expect, vi, beforeEach } from "vitest";
import bcrypt from "bcrypt";

/**
 * Regression coverage for Finding AUTH-03 / Ticket SEC-024
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, neither changePassword nor resetPassword revoked anything — an attacker
 * holding a hijacked session or refresh token kept full access even after the legitimate user
 * "fixed" the compromise by changing their password. This suite covers: (1) wiring — both
 * flows call the existing bulk revocation primitives (sessionService.revokeAllUserSessions,
 * tokenService.revokeAllUserTokens) with the correct userId and log the cascade with accurate
 * counts; (2) the ticket's own required end-to-end scenario — establish a real session, change
 * the password, then confirm the pre-existing session is rejected — using the real
 * sessionService/session.repository code against an in-memory prisma.userSession simulation
 * (not a bare mocked return value), so this proves the actual revocation mechanism, not just
 * that some function was called.
 */

vi.mock("../user.repository.js", () => ({
    userRepository: { findById: vi.fn(), update: vi.fn() },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logPasswordChanged: vi.fn(),
        logPasswordResetCompleted: vi.fn(),
        logPasswordResetRequested: vi.fn(),
        logSecurityRevocationCascade: vi.fn(),
    },
}));

vi.mock("../../email/email.service.js", () => ({
    emailService: { sendPasswordResetEmail: vi.fn(), SendVerificationEmail: vi.fn() },
}));

vi.mock("../../workspaces/workspace.service.js", () => ({
    workspaceService: {},
}));

const USER_ID = "user-1";
const USER_EMAIL = "victim@example.com";
const STRONG_PASSWORD = "Tr0ub4dor&9284Zebra!";
const CURRENT_PASSWORD = "current-genuinely-strong-Pw!9284";

describe("Session/token revocation cascade — wiring (SEC-024 / AUTH-03)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        global.fetch = vi.fn().mockRejectedValue(new Error("network unreachable in test"));
    });

    it("changePassword revokes all sessions and tokens for the user, and logs the cascade with accurate counts", async () => {
        vi.resetModules();

        vi.doMock("../../lib/prisma.js", () => ({
            prisma: { passwordReset: { findUnique: vi.fn(), update: vi.fn() } },
        }));
        vi.doMock("../../lib/redis.js", () => ({ redis: { get: vi.fn(), setex: vi.fn(), del: vi.fn() } }));
        vi.doMock("../../session/session.service.js", () => ({
            sessionService: { revokeAllUserSessions: vi.fn().mockResolvedValue(3) },
        }));
        vi.doMock("../../token/index.js", () => ({
            tokenService: {
                revokeAllUserTokens: vi.fn().mockResolvedValue({ refreshTokensRevoked: 2, accessTokensBlacklisted: 5 }),
            },
        }));

        const { userServices } = await import("../user.service.js");
        const { userRepository } = await import("../user.repository.js");
        const { auditService } = await import("../../audit/audit.service.js");
        const { sessionService } = await import("../../session/session.service.js");
        const { tokenService } = await import("../../token/index.js");

        const currentHash = await bcrypt.hash(CURRENT_PASSWORD, 4);
        (userRepository.findById as any).mockResolvedValue({
            id: USER_ID,
            email: USER_EMAIL,
            username: "victim",
            passwordHash: currentHash,
        });
        (userRepository.update as any).mockResolvedValue({});

        await userServices.changePassword(USER_ID, CURRENT_PASSWORD, STRONG_PASSWORD, "203.0.113.1", "test-agent");

        expect(sessionService.revokeAllUserSessions).toHaveBeenCalledWith(USER_ID);
        expect(tokenService.revokeAllUserTokens).toHaveBeenCalledWith(USER_ID);
        expect(auditService.logSecurityRevocationCascade).toHaveBeenCalledWith(
            USER_ID,
            "password_change",
            { sessionsRevoked: 3, refreshTokensRevoked: 2, accessTokensBlacklisted: 5 },
            "203.0.113.1",
            "test-agent"
        );
    });

    it("resetPassword revokes all sessions and tokens for the token's owner, and logs the cascade", async () => {
        vi.resetModules();

        vi.doMock("../../lib/prisma.js", () => ({
            prisma: {
                passwordReset: {
                    findUnique: vi.fn().mockResolvedValue({
                        userId: USER_ID,
                        used: false,
                        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
                    }),
                    update: vi.fn().mockResolvedValue({}),
                    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
                },
            },
        }));
        vi.doMock("../../lib/redis.js", () => ({ redis: { get: vi.fn(), setex: vi.fn(), del: vi.fn() } }));
        vi.doMock("../../session/session.service.js", () => ({
            sessionService: { revokeAllUserSessions: vi.fn().mockResolvedValue(1) },
        }));
        vi.doMock("../../token/index.js", () => ({
            tokenService: {
                revokeAllUserTokens: vi.fn().mockResolvedValue({ refreshTokensRevoked: 1, accessTokensBlacklisted: 1 }),
            },
        }));

        const { userServices } = await import("../user.service.js");
        const { userRepository } = await import("../user.repository.js");
        const { auditService } = await import("../../audit/audit.service.js");
        const { sessionService } = await import("../../session/session.service.js");
        const { tokenService } = await import("../../token/index.js");

        (userRepository.findById as any).mockResolvedValue({ id: USER_ID, email: USER_EMAIL, username: "victim" });
        (userRepository.update as any).mockResolvedValue({});

        await userServices.resetPassword("raw-reset-token", STRONG_PASSWORD);

        expect(sessionService.revokeAllUserSessions).toHaveBeenCalledWith(USER_ID);
        expect(tokenService.revokeAllUserTokens).toHaveBeenCalledWith(USER_ID);
        expect(auditService.logSecurityRevocationCascade).toHaveBeenCalledWith(
            USER_ID,
            "password_reset",
            { sessionsRevoked: 1, refreshTokensRevoked: 1, accessTokensBlacklisted: 1 },
            undefined,
            undefined
        );
    });
});

describe("End-to-end: a pre-existing session is rejected after a password change (SEC-024 / AUTH-03, ticket's own required test)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.resetModules();
        global.fetch = vi.fn().mockRejectedValue(new Error("network unreachable in test"));
    });

    it("establish a session, change the password, then confirm the pre-existing session is rejected", async () => {
        // A minimal in-memory simulation of the userSession table — real session.service.ts /
        // session.repository.ts code runs against this, so this genuinely exercises the
        // revocation mechanism rather than asserting a mocked function was merely called.
        const sessions = new Map<string, { id: string; userId: string; revokedAt: Date | null; expiresAt: Date }>();
        const SESSION_TOKEN = "pre-existing-session-token";
        sessions.set(SESSION_TOKEN, {
            id: "session-row-1",
            userId: USER_ID,
            revokedAt: null,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        });

        // vi.doMock registrations for these paths persist across tests in this file (resetModules
        // clears the module cache, but not the mock-factory registration) — session.service.js
        // was stubbed in the earlier wiring tests above; this test needs the REAL implementation.
        vi.doUnmock("../../session/session.service.js");

        vi.doMock("../user.repository.js", () => ({
            userRepository: { findById: vi.fn(), update: vi.fn() },
        }));
        vi.doMock("../../audit/audit.service.js", () => ({
            auditService: {
                logPasswordChanged: vi.fn(),
                logSecurityRevocationCascade: vi.fn(),
            },
        }));
        vi.doMock("../../email/email.service.js", () => ({
            emailService: { sendPasswordResetEmail: vi.fn(), SendVerificationEmail: vi.fn() },
        }));
        vi.doMock("../../workspaces/workspace.service.js", () => ({ workspaceService: {} }));
        vi.doMock("../../token/index.js", () => ({
            tokenService: {
                revokeAllUserTokens: vi.fn().mockResolvedValue({ refreshTokensRevoked: 0, accessTokensBlacklisted: 0 }),
            },
        }));
        vi.doMock("../../lib/prisma.js", () => ({
            prisma: {
                passwordReset: { findUnique: vi.fn(), update: vi.fn() },
                userSession: {
                    findUnique: vi.fn(({ where: { sessionToken } }: any) => {
                        const row = sessions.get(sessionToken);
                        return Promise.resolve(row ? { ...row, sessionToken } : null);
                    }),
                    updateMany: vi.fn(({ where, data }: any) => {
                        let count = 0;
                        for (const [, row] of sessions) {
                            if (row.userId === where.userId && row.revokedAt === null) {
                                row.revokedAt = data.revokedAt;
                                count++;
                            }
                        }
                        return Promise.resolve({ count });
                    }),
                    update: vi.fn().mockResolvedValue({}),
                },
            },
        }));

        const { userServices } = await import("../user.service.js");
        const { userRepository } = await import("../user.repository.js");
        const { sessionService } = await import("../../session/session.service.js");

        const currentHash = await bcrypt.hash(CURRENT_PASSWORD, 4);
        (userRepository.findById as any).mockResolvedValue({
            id: USER_ID,
            email: USER_EMAIL,
            username: "victim",
            passwordHash: currentHash,
        });
        (userRepository.update as any).mockResolvedValue({});

        // Baseline: the pre-existing session is valid before the password change.
        const before = await sessionService.validateSession(SESSION_TOKEN);
        expect(before.isValid).toBe(true);

        await userServices.changePassword(USER_ID, CURRENT_PASSWORD, STRONG_PASSWORD);

        // The exact scenario the ticket requires: attempting to use the pre-existing session
        // after the password change must now be rejected.
        const after = await sessionService.validateSession(SESSION_TOKEN);
        expect(after.isValid).toBe(false);
    });
});
