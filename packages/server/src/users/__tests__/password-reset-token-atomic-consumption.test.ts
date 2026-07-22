import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";

/**
 * Regression coverage for Finding AUTH-04 / Ticket SEC-030
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, resetPassword read the PasswordReset row, checked `used`, then performed a
 * separate, unconditional prisma.passwordReset.update({ data: { used: true } }) alongside the
 * password-hash write via Promise.all — no guard tied either write back to the still-unused
 * state observed at read time. Two concurrent requests presenting the same valid reset token
 * could both pass the check before either write committed, both being treated as a successful
 * reset — the third instance of the same TOCTOU class already fixed for authorization codes
 * (SEC-007) and MFA backup codes (SEC-029).
 *
 * This suite drives an in-memory prisma.passwordReset mock whose updateMany genuinely evaluates
 * the `where: { tokenHash, used: false }` conditional against mutable stored state, so it proves
 * the atomic-consumption guard itself. The ticket's own required test — fire two concurrent
 * POST /reset-password requests with the same valid token, assert exactly one succeeds — is
 * covered directly via Promise.allSettled (the loser now throws invalid_token, it does not
 * silently succeed).
 */

let storedReset: { tokenHash: string; userId: string; used: boolean; expiresAt: Date };

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        passwordReset: {
            findUnique: vi.fn(({ where }: any) =>
                Promise.resolve(where.tokenHash === storedReset.tokenHash ? { ...storedReset } : null)
            ),
            // Mirrors the real conditional-update pattern: only flips used when the row is still
            // in the state the caller expects (used: false) — the DB-level guard against a
            // concurrent winner having already consumed this row.
            updateMany: vi.fn(({ where, data }: any) => {
                if (where.tokenHash === storedReset.tokenHash && where.used === false && storedReset.used === false) {
                    storedReset.used = data.used;
                    return Promise.resolve({ count: 1 });
                }
                return Promise.resolve({ count: 0 });
            }),
            update: vi.fn(),
            create: vi.fn(),
        },
    },
}));

vi.mock("../user.repository.js", () => ({
    userRepository: {
        findById: vi.fn().mockResolvedValue({ id: "user-1", email: "victim@example.com", username: "victim" }),
        update: vi.fn().mockResolvedValue({}),
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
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

vi.mock("../../session/session.service.js", () => ({
    sessionService: { revokeAllUserSessions: vi.fn().mockResolvedValue(0) },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: {
        revokeAllUserTokens: vi.fn().mockResolvedValue({ refreshTokensRevoked: 0, accessTokensBlacklisted: 0 }),
    },
}));

import { userServices as userService } from "../user.service.js";
import { prisma } from "../../lib/prisma.js";

const RAW_TOKEN = "raw-reset-token";
const STRONG_PASSWORD = "Tr0ub4dor&9284Zebra!";

const originalFetch = global.fetch;

describe("Password-reset token consumption is atomic (SEC-030 / AUTH-04)", () => {
    beforeEach(async () => {
        vi.clearAllMocks();
        global.fetch = vi.fn().mockRejectedValue(new Error("network unreachable in test"));

        const crypto = await import("crypto");
        storedReset = {
            tokenHash: crypto.createHash("sha256").update(RAW_TOKEN).digest("hex"),
            userId: "user-1",
            used: false,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        };
    });

    it("two concurrent resets with the same valid token: exactly one succeeds", async () => {
        const results = await Promise.allSettled([
            userService.resetPassword(RAW_TOKEN, STRONG_PASSWORD),
            userService.resetPassword(RAW_TOKEN, STRONG_PASSWORD),
        ]);

        const fulfilled = results.filter((r) => r.status === "fulfilled");
        const rejected = results.filter((r) => r.status === "rejected");

        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
            statusCode: 400,
            code: "invalid_token",
        });
        expect(storedReset.used).toBe(true);
    });

    it("the used-flip is conditional on used: false, not a bare unconditional update", async () => {
        await userService.resetPassword(RAW_TOKEN, STRONG_PASSWORD);

        expect(prisma.passwordReset.updateMany).toHaveBeenCalledWith({
            where: { tokenHash: storedReset.tokenHash, used: false },
            data: { used: true },
        });
    });

    it("a token already consumed before this call starts is rejected up front, never reaching the atomic write", async () => {
        storedReset.used = true;

        await expect(userService.resetPassword(RAW_TOKEN, STRONG_PASSWORD)).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_token",
        });

        expect(prisma.passwordReset.updateMany).not.toHaveBeenCalled();
    });

    afterAll(() => {
        global.fetch = originalFetch;
    });
});
