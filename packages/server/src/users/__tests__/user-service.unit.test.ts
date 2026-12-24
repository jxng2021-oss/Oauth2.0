import { describe, it, expect, vi, beforeEach } from "vitest";
import bcrypt from "bcrypt";
import crypto from "crypto";

/**
 * Unit coverage for user.service.ts flows not already pinned by the security regression suites:
 * two-step signup (pending state in Redis, hashed code, attempt limit, uniqueness re-check),
 * resend, login lockout/unlock bookkeeping, profile update, the password-reset request (incl.
 * the unverified-email branch and enumeration-safe "ok"), verification-token creation, and
 * sanitize(). Real bcrypt and node:crypto; Redis, Prisma and collaborators are mocked.
 */

const store = vi.hoisted(() => new Map<string, string>());

vi.mock("../../lib/redis.js", () => ({
    redis: {
        setex: vi.fn(async (k: string, _ttl: number, v: string) => {
            store.set(k, v);
            return "OK";
        }),
        get: vi.fn(async (k: string) => store.get(k) ?? null),
        del: vi.fn(async (k: string) => (store.delete(k) ? 1 : 0)),
    },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        passwordReset: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
        verificationToken: { create: vi.fn() },
    },
}));

vi.mock("../user.repository.js", () => ({
    userRepository: {
        findByEmail: vi.fn(),
        findByUserName: vi.fn(),
        findById: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        incrementFailedLogins: vi.fn(),
        resetFailedLogin: vi.fn(),
        lockAccount: vi.fn(),
    },
}));

vi.mock("../../email/email.service.js", () => ({
    emailService: {
        sendSignupVerificationCode: vi.fn(),
        SendVerificationEmail: vi.fn(),
        sendPasswordResetEmail: vi.fn(),
    },
}));

vi.mock("../../password/password.service.js", () => ({
    passwordValidator: { validate: vi.fn() },
}));

vi.mock("../../workspaces/workspace.service.js", () => ({
    workspaceService: { createPersonalWorkspace: vi.fn() },
}));

vi.mock("../../metrics/metrics.service.js", () => ({
    metricsService: { incrementAccountLockout: vi.fn() },
}));

vi.mock("../../security/security-revocation.service.js", () => ({
    securityRevocationService: { revokeAllForUser: vi.fn() },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logAccountLocked: vi.fn(),
        logLoginFailed: vi.fn(),
        logAccountUnlocked: vi.fn(),
        logPasswordResetRequested: vi.fn(),
        logPasswordResetCompleted: vi.fn(),
    },
}));

import { userServices } from "../user.service.js";
import { userRepository } from "../user.repository.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { emailService } from "../../email/email.service.js";
import { passwordValidator } from "../../password/password.service.js";
import { workspaceService } from "../../workspaces/workspace.service.js";
import { auditService } from "../../audit/audit.service.js";
import { securityRevocationService } from "../../security/security-revocation.service.js";

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const KEY = "signup:pending:alice@example.com";

function lastSentCode(): string {
    const calls = (emailService.sendSignupVerificationCode as any).mock.calls;
    return calls[calls.length - 1][1];
}

describe("userServices", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        store.clear();
        (passwordValidator.validate as any).mockResolvedValue({ isValid: true });
        (userRepository.findByEmail as any).mockResolvedValue(null);
        (userRepository.findByUserName as any).mockResolvedValue(null);
    });

    describe("startSignup", () => {
        const data = { email: "Alice@Example.com", username: "alice", password: "Correct-Horse-9", givenName: "A" };

        it("stores a pending signup (bcrypt password hash, sha256 code hash, 0 attempts) for 15 minutes and emails a 6-digit code", async () => {
            await userServices.startSignup(data);

            expect(redis.setex).toHaveBeenCalledWith(KEY, 900, expect.any(String));
            const pending = JSON.parse(store.get(KEY)!);
            const code = lastSentCode();
            expect(code).toMatch(/^\d{6}$/);
            expect(emailService.sendSignupVerificationCode).toHaveBeenCalledWith("Alice@Example.com", code);
            expect(pending).toMatchObject({ username: "alice", givenName: "A", attempts: 0, codeHash: sha256(code) });
            expect(pending.passwordHash).not.toContain("Correct-Horse-9");
            expect(await bcrypt.compare("Correct-Horse-9", pending.passwordHash)).toBe(true);
            expect(passwordValidator.validate).toHaveBeenCalledWith("Correct-Horse-9", ["Alice@Example.com", "alice"]);
        });

        it("rejects an already-registered email with 409 email_taken", async () => {
            (userRepository.findByEmail as any).mockResolvedValue({ id: "x" });
            await expect(userServices.startSignup(data)).rejects.toMatchObject({
                statusCode: 409,
                code: "email_taken",
            });
            expect(redis.setex).not.toHaveBeenCalled();
        });

        it("rejects a taken username with 409 username_taken", async () => {
            (userRepository.findByUserName as any).mockResolvedValue({ id: "x" });
            await expect(userServices.startSignup(data)).rejects.toMatchObject({
                statusCode: 409,
                code: "username_taken",
            });
        });

        it("rejects a weak password with the validator's reason and sends no email", async () => {
            (passwordValidator.validate as any).mockResolvedValue({
                isValid: false,
                reason: "Password found in breach",
            });
            await expect(userServices.startSignup(data)).rejects.toMatchObject({
                statusCode: 400,
                code: "weak_password",
                message: "Password found in breach",
            });
            expect(emailService.sendSignupVerificationCode).not.toHaveBeenCalled();
        });
    });

    describe("resendSignupCode", () => {
        it("fails with signup_not_found when nothing is pending", async () => {
            await expect(userServices.resendSignupCode("alice@example.com")).rejects.toMatchObject({
                code: "signup_not_found",
            });
        });

        it("replaces the code hash, resets attempts and keeps the pending account data", async () => {
            store.set(KEY, JSON.stringify({ username: "alice", passwordHash: "h", codeHash: "old", attempts: 3 }));

            await userServices.resendSignupCode("ALICE@example.com");

            const pending = JSON.parse(store.get(KEY)!);
            expect(pending).toEqual({
                username: "alice",
                passwordHash: "h",
                codeHash: sha256(lastSentCode()),
                attempts: 0,
            });
        });
    });

    describe("verifySignupCode", () => {
        function seed(attempts = 0) {
            store.set(
                KEY,
                JSON.stringify({
                    username: "alice",
                    passwordHash: "bcrypt-h",
                    givenName: "A",
                    codeHash: sha256("123456"),
                    attempts,
                })
            );
        }

        it("fails with signup_expired when the pending entry is gone", async () => {
            await expect(userServices.verifySignupCode("alice@example.com", "123456")).rejects.toMatchObject({
                code: "signup_expired",
            });
        });

        it("counts a wrong code as an attempt and keeps the pending signup", async () => {
            seed(1);
            await expect(userServices.verifySignupCode("alice@example.com", "000000")).rejects.toMatchObject({
                statusCode: 400,
                code: "invalid_code",
            });
            expect(JSON.parse(store.get(KEY)!).attempts).toBe(2);
            expect(userRepository.create).not.toHaveBeenCalled();
        });

        it("discards the pending signup on the 5th wrong attempt", async () => {
            seed(4);
            await expect(userServices.verifySignupCode("alice@example.com", "000000")).rejects.toMatchObject({
                code: "too_many_attempts",
            });
            expect(store.has(KEY)).toBe(false);
        });

        it("creates a verified user, provisions a personal workspace and clears the pending entry", async () => {
            seed();
            (userRepository.create as any).mockResolvedValue({ id: "u-new" });

            const user = await userServices.verifySignupCode("alice@example.com", "123456");

            expect(user).toEqual({ id: "u-new" });
            expect(userRepository.create).toHaveBeenCalledWith({
                email: "alice@example.com",
                username: "alice",
                passwordHash: "bcrypt-h",
                givenName: "A",
                familyName: undefined,
                emailVerified: true,
            });
            expect(workspaceService.createPersonalWorkspace).toHaveBeenCalledWith("u-new");
            expect(store.has(KEY)).toBe(false);
        });

        it("re-checks email uniqueness at verification time and discards the pending signup", async () => {
            seed();
            (userRepository.findByEmail as any).mockResolvedValue({ id: "other" });
            await expect(userServices.verifySignupCode("alice@example.com", "123456")).rejects.toMatchObject({
                statusCode: 409,
                code: "email_taken",
            });
            expect(store.has(KEY)).toBe(false);
            expect(userRepository.create).not.toHaveBeenCalled();
        });

        it("re-checks username uniqueness at verification time", async () => {
            seed();
            (userRepository.findByUserName as any).mockResolvedValue({ id: "other" });
            await expect(userServices.verifySignupCode("alice@example.com", "123456")).rejects.toMatchObject({
                code: "username_taken",
            });
            expect(store.has(KEY)).toBe(false);
        });
    });

    describe("validateCredentials", () => {
        let hash: string;
        beforeEach(async () => {
            hash ??= await bcrypt.hash("right-password", 4);
        });

        it("rejects a deactivated account with 403 before checking the password", async () => {
            (userRepository.findByEmail as any).mockResolvedValue({ id: "u1", isActive: false, passwordHash: hash });
            await expect(userServices.validateCredentials("a@b.co", "right-password")).rejects.toMatchObject({
                statusCode: 403,
            });
            expect(userRepository.incrementFailedLogins).not.toHaveBeenCalled();
        });

        it("rejects a currently-locked account with 423 and the minutes remaining", async () => {
            (userRepository.findByEmail as any).mockResolvedValue({
                id: "u1",
                isActive: true,
                passwordHash: hash,
                lockedUntil: new Date(Date.now() + 10 * 60 * 1000 - 1000),
            });
            await expect(userServices.validateCredentials("a@b.co", "right-password")).rejects.toMatchObject({
                statusCode: 423,
                message: "Account locked. Try again in 10 minutes",
            });
        });

        it("a successful login after an expired lock resets counters and audits the unlock", async () => {
            const user = { id: "u1", isActive: true, passwordHash: hash, lockedUntil: new Date(Date.now() - 1000) };
            (userRepository.findByEmail as any).mockResolvedValue(user);

            await expect(userServices.validateCredentials("a@b.co", "right-password", "1.1.1.1", "ua")).resolves.toBe(
                user
            );

            expect(userRepository.resetFailedLogin).toHaveBeenCalledWith("u1");
            expect(auditService.logAccountUnlocked).toHaveBeenCalledWith("u1", "1.1.1.1", "ua");
        });

        it("a successful login on a never-locked account does not audit an unlock", async () => {
            (userRepository.findByEmail as any).mockResolvedValue({
                id: "u1",
                isActive: true,
                passwordHash: hash,
                lockedUntil: null,
            });
            await userServices.validateCredentials("a@b.co", "right-password");
            expect(userRepository.resetFailedLogin).toHaveBeenCalledWith("u1");
            expect(auditService.logAccountUnlocked).not.toHaveBeenCalled();
        });

        it("a wrong password below the threshold is a 401 and is audited as a failed login", async () => {
            (userRepository.findByEmail as any).mockResolvedValue({
                id: "u1",
                isActive: true,
                passwordHash: hash,
                lockedUntil: null,
            });
            (userRepository.incrementFailedLogins as any).mockResolvedValue({
                failedLoginAttempts: 2,
                failedLoginIps: ["1.1.1.1"],
            });

            await expect(userServices.validateCredentials("a@b.co", "wrong", "1.1.1.1", "ua")).rejects.toMatchObject({
                statusCode: 401,
                code: "invalid_credentials",
            });

            expect(userRepository.incrementFailedLogins).toHaveBeenCalledWith("u1", "1.1.1.1");
            expect(auditService.logLoginFailed).toHaveBeenCalledWith("u1", "1.1.1.1", "ua", "invalid_password");
            expect(userRepository.lockAccount).not.toHaveBeenCalled();
        });

        it("the 5th single-source failure locks the account for 30 minutes", async () => {
            vi.useFakeTimers({ now: new Date("2026-06-01T12:00:00Z"), toFake: ["Date"] });
            try {
                (userRepository.findByEmail as any).mockResolvedValue({
                    id: "u1",
                    isActive: true,
                    passwordHash: hash,
                    lockedUntil: null,
                });
                (userRepository.incrementFailedLogins as any).mockResolvedValue({
                    failedLoginAttempts: 5,
                    failedLoginIps: ["1.1.1.1"],
                });

                await expect(userServices.validateCredentials("a@b.co", "wrong", "1.1.1.1")).rejects.toMatchObject({
                    statusCode: 423,
                });

                expect(userRepository.lockAccount).toHaveBeenCalledWith("u1", new Date("2026-06-01T12:30:00Z"));
                expect(auditService.logAccountLocked).toHaveBeenCalledWith("u1", "1.1.1.1", undefined, {
                    pattern: "single-source",
                    distinctIpCount: 1,
                    failedAttempts: 5,
                });
            } finally {
                vi.useRealTimers();
            }
        });
    });

    describe("updateProfile", () => {
        it("updates an existing user", async () => {
            (userRepository.findById as any).mockResolvedValue({ id: "u1" });
            (userRepository.update as any).mockResolvedValue({ id: "u1", givenName: "B" });
            await expect(userServices.updateProfile("u1", { givenName: "B" })).resolves.toEqual({
                id: "u1",
                givenName: "B",
            });
            expect(userRepository.update).toHaveBeenCalledWith("u1", { givenName: "B" });
        });

        it("returns 404 for a missing user", async () => {
            (userRepository.findById as any).mockResolvedValue(null);
            await expect(userServices.updateProfile("u1", {})).rejects.toMatchObject({ statusCode: 404 });
            expect(userRepository.update).not.toHaveBeenCalled();
        });
    });

    describe("changePassword", () => {
        it("returns 404 for a missing user", async () => {
            (userRepository.findById as any).mockResolvedValue(null);
            await expect(userServices.changePassword("u1", "a", "b")).rejects.toMatchObject({ statusCode: 404 });
        });

        it("screens the new password against the user's email and empty username when none is set", async () => {
            const hash = await bcrypt.hash("current", 4);
            (userRepository.findById as any).mockResolvedValue({
                id: "u1",
                email: "a@b.co",
                username: null,
                passwordHash: hash,
            });
            (passwordValidator.validate as any).mockResolvedValue({ isValid: false, reason: "too weak" });

            await expect(userServices.changePassword("u1", "current", "weakpass")).rejects.toMatchObject({
                code: "weak_password",
            });

            expect(passwordValidator.validate).toHaveBeenCalledWith("weakpass", ["a@b.co", ""]);
            expect(userRepository.update).not.toHaveBeenCalled();
            expect(securityRevocationService.revokeAllForUser).not.toHaveBeenCalled();
        });
    });

    describe("requestPasswordReset", () => {
        it("returns 'ok' for an unknown email without creating a token (no enumeration)", async () => {
            await expect(userServices.requestPasswordReset("nobody@x.io", "ip", "ua")).resolves.toBe("ok");
            expect(auditService.logPasswordResetRequested).toHaveBeenCalledWith(undefined, "ip", "ua");
            expect(prisma.passwordReset.create).not.toHaveBeenCalled();
            expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
        });

        it("for an unverified email sends a verification email instead of a reset link", async () => {
            (userRepository.findByEmail as any).mockResolvedValue({ id: "u1", email: "a@b.co", emailVerified: false });

            const result = await userServices.requestPasswordReset("a@b.co");

            expect(result).toBe("unverified_process_triggered");
            const [{ data }] = (prisma.verificationToken.create as any).mock.calls[0];
            const [, rawToken] = (emailService.SendVerificationEmail as any).mock.calls[0];
            expect(emailService.SendVerificationEmail).toHaveBeenCalledWith("a@b.co", rawToken);
            expect(data).toMatchObject({ userId: "u1", token: sha256(rawToken) });
            expect(prisma.passwordReset.create).not.toHaveBeenCalled();
        });

        it("for a verified email stores only the sha256 of a 1-hour token and emails the raw token", async () => {
            vi.useFakeTimers({ now: new Date("2026-06-01T12:00:00Z"), toFake: ["Date"] });
            try {
                (userRepository.findByEmail as any).mockResolvedValue({
                    id: "u1",
                    email: "a@b.co",
                    emailVerified: true,
                });

                const raw = await userServices.requestPasswordReset("a@b.co");

                expect(raw).toMatch(/^[0-9a-f]{64}$/);
                expect(prisma.passwordReset.create).toHaveBeenCalledWith({
                    data: { userId: "u1", tokenHash: sha256(raw), expiresAt: new Date("2026-06-01T13:00:00Z") },
                });
                expect(emailService.sendPasswordResetEmail).toHaveBeenCalledWith("a@b.co", raw);
            } finally {
                vi.useRealTimers();
            }
        });
    });

    describe("createVerificationToken", () => {
        it("persists a 1h sha256-hashed token (the lifetime the email states) and returns the raw value", async () => {
            vi.useFakeTimers({ now: new Date("2026-06-01T12:00:00Z"), toFake: ["Date"] });
            try {
                const raw = await userServices.createVerificationToken("u1");
                expect(prisma.verificationToken.create).toHaveBeenCalledWith({
                    data: { userId: "u1", token: sha256(raw), expiresAt: new Date("2026-06-01T13:00:00Z") },
                });
            } finally {
                vi.useRealTimers();
            }
        });
    });

    describe("resetPassword", () => {
        it("rejects an expired token", async () => {
            (prisma.passwordReset.findUnique as any).mockResolvedValue({
                userId: "u1",
                used: false,
                expiresAt: new Date(Date.now() - 1000),
            });
            await expect(userServices.resetPassword("t", "p")).rejects.toMatchObject({ code: "invalid_token" });
            expect(prisma.passwordReset.findUnique).toHaveBeenCalledWith({ where: { tokenHash: sha256("t") } });
        });

        it("returns 404 when the token's user no longer exists", async () => {
            (prisma.passwordReset.findUnique as any).mockResolvedValue({
                userId: "u1",
                used: false,
                expiresAt: new Date(Date.now() + 60_000),
            });
            (userRepository.findById as any).mockResolvedValue(null);
            await expect(userServices.resetPassword("t", "p")).rejects.toMatchObject({ statusCode: 404 });
            expect(prisma.passwordReset.updateMany).not.toHaveBeenCalled();
        });
    });

    describe("sanitize", () => {
        it("removes passwordHash and mfaSecret and keeps everything else", () => {
            const safe = userServices.sanitize({
                id: "u1",
                email: "e",
                passwordHash: "h",
                mfaSecret: "s",
                mfaEnabled: true,
            } as any);
            expect(safe).toEqual({ id: "u1", email: "e", mfaEnabled: true });
        });
    });
});
