import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import bcrypt from "bcrypt";

/**
 * Regression coverage for Finding AUTH-01 / Ticket SEC-022
 * (docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, passwordValidator.validate was only ever called from startSignup — neither
 * changePassword nor resetPassword screened the new password at all, letting an account be
 * downgraded to a weak or known-banned-pattern password that would have been rejected at
 * signup. This suite drives the ticket's own required test: attempting to change/reset into a
 * known-banned-pattern password is rejected. The happy path (a genuinely strong password) mocks
 * global.fetch to simulate the HIBP breach-check network call failing closed (isPwned: false on
 * any fetch error, per checkPwned's existing catch-and-continue behavior) — this keeps the test
 * hermetic without asserting on the separate HIBP-endpoint bug tracked by Ticket SEC-023.
 */

vi.mock("../user.repository.js", () => ({
    userRepository: {
        findById: vi.fn(),
        update: vi.fn(),
    },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        passwordReset: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    },
}));

vi.mock("../../lib/redis.js", () => ({
    redis: { get: vi.fn(), setex: vi.fn(), del: vi.fn() },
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

// Ticket SEC-024 (Finding AUTH-03): changePassword/resetPassword now cascade into session/token
// revocation — mocked here since this file's own purpose is the SEC-022 password-screening
// behavior, not the revocation cascade itself (see password-revocation-cascade.test.ts).
vi.mock("../../session/session.service.js", () => ({
    sessionService: { revokeAllUserSessions: vi.fn().mockResolvedValue(0) },
}));

vi.mock("../../token/index.js", () => ({
    tokenService: {
        revokeAllUserTokens: vi.fn().mockResolvedValue({ refreshTokensRevoked: 0, accessTokensBlacklisted: 0 }),
    },
}));

import { userServices as userService } from "../user.service.js";
import { userRepository } from "../user.repository.js";
import { prisma } from "../../lib/prisma.js";

const USER_ID = "user-1";
const USER_EMAIL = "victim@example.com";
const USER_USERNAME = "victimuser";
const KNOWN_BANNED_PATTERN_PASSWORD = "password12345"; // contains the banned word "password"
const CURRENT_PASSWORD = "current-genuinely-strong-Pw!9284";

const originalFetch = global.fetch;

describe("Password strength/breach screening on change and reset (SEC-022 / AUTH-01)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        // Simulates the HIBP network call failing closed — checkPwned catches any fetch error
        // and returns isPwned:false, so a genuinely strong password still passes overall.
        global.fetch = vi.fn().mockRejectedValue(new Error("network unreachable in test"));
    });

    describe("changePassword", () => {
        it("rejects a known-banned-pattern new password", async () => {
            const currentHash = await bcrypt.hash(CURRENT_PASSWORD, 4);
            (userRepository.findById as any).mockResolvedValue({
                id: USER_ID,
                email: USER_EMAIL,
                username: USER_USERNAME,
                passwordHash: currentHash,
            });

            await expect(
                userService.changePassword(USER_ID, CURRENT_PASSWORD, KNOWN_BANNED_PATTERN_PASSWORD)
            ).rejects.toMatchObject({ statusCode: 400, code: "weak_password" });

            expect(userRepository.update).not.toHaveBeenCalled();
        });

        it("accepts a genuinely strong new password", async () => {
            const currentHash = await bcrypt.hash(CURRENT_PASSWORD, 4);
            (userRepository.findById as any).mockResolvedValue({
                id: USER_ID,
                email: USER_EMAIL,
                username: USER_USERNAME,
                passwordHash: currentHash,
            });
            (userRepository.update as any).mockResolvedValue({});

            await userService.changePassword(USER_ID, CURRENT_PASSWORD, "Tr0ub4dor&9284Zebra!");

            expect(userRepository.update).toHaveBeenCalledWith(USER_ID, { passwordHash: expect.any(String) });
        });
    });

    describe("resetPassword", () => {
        const RAW_TOKEN = "raw-reset-token";

        beforeEach(() => {
            (prisma.passwordReset.findUnique as any).mockResolvedValue({
                userId: USER_ID,
                used: false,
                expiresAt: new Date(Date.now() + 60 * 60 * 1000),
            });
            (prisma.passwordReset.update as any).mockResolvedValue({});
            (prisma.passwordReset.updateMany as any).mockResolvedValue({ count: 1 });
        });

        it("rejects a known-banned-pattern new password", async () => {
            (userRepository.findById as any).mockResolvedValue({
                id: USER_ID,
                email: USER_EMAIL,
                username: USER_USERNAME,
            });

            await expect(userService.resetPassword(RAW_TOKEN, KNOWN_BANNED_PATTERN_PASSWORD)).rejects.toMatchObject({
                statusCode: 400,
                code: "weak_password",
            });

            expect(userRepository.update).not.toHaveBeenCalled();
            expect(prisma.passwordReset.updateMany).not.toHaveBeenCalled();
        });

        it("accepts a genuinely strong new password", async () => {
            (userRepository.findById as any).mockResolvedValue({
                id: USER_ID,
                email: USER_EMAIL,
                username: USER_USERNAME,
            });
            (userRepository.update as any).mockResolvedValue({});

            await userService.resetPassword(RAW_TOKEN, "Tr0ub4dor&9284Zebra!");

            expect(userRepository.update).toHaveBeenCalledWith(USER_ID, { passwordHash: expect.any(String) });
        });

        it("still works correctly for a user with no username (nullable field)", async () => {
            (userRepository.findById as any).mockResolvedValue({ id: USER_ID, email: USER_EMAIL, username: null });
            (userRepository.update as any).mockResolvedValue({});

            await userService.resetPassword(RAW_TOKEN, "Tr0ub4dor&9284Zebra!");

            expect(userRepository.update).toHaveBeenCalled();
        });
    });

    afterAll(() => {
        global.fetch = originalFetch;
    });
});
