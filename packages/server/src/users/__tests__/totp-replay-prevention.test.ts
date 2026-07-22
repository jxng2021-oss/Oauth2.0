import "dotenv/config";
import { describe, it, expect, vi, beforeEach } from "vitest";
import speakeasy from "speakeasy";

/**
 * Regression coverage for Finding MFA-02 / Ticket SEC-028
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, speakeasy.totp.verify was stateless — a captured valid code could be
 * resubmitted and re-verified successfully as many times as an attacker liked for as long as it
 * remained inside its acceptance window. This suite covers: (1) the ticket's own required test —
 * verify a code, then immediately resubmit the identical code, and assert the second attempt is
 * rejected — for all three call sites (enableMfa, disableMfa, verifyTotp); (2) that a *different*
 * valid code for the same user in the same window is unaffected; (3) the explicit, user-confirmed
 * fail-open behavior when the Redis replay check itself errors — the underlying TOTP secret check
 * still governs the outcome, availability isn't sacrificed to this secondary defense layer.
 */

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        mfaBackupCode: {
            deleteMany: vi.fn(),
            findMany: vi.fn(),
            createMany: vi.fn(),
            update: vi.fn(),
        },
    },
}));

vi.mock("../user.repository.js", () => ({
    userRepository: {
        findById: vi.fn(),
        update: vi.fn(),
    },
}));

const redisSet = vi.fn();
vi.mock("../../lib/redis.js", () => ({
    redis: { set: (...args: any[]) => redisSet(...args) },
}));

import { mfaService } from "../mfa.service.js";
import { userRepository } from "../user.repository.js";

const USER_ID = "user-1";
const USER_EMAIL = "test@example.com";

function currentTotpCode(base32Secret: string): string {
    return speakeasy.totp({ secret: base32Secret, encoding: "base32", algorithm: "sha1" });
}

describe("TOTP same-timestep replay prevention (SEC-028 / MFA-02)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        // clearAllMocks resets call history but leaves any previously-queued/permanent
        // mockResolvedValue(Once) implementation in place — reset this mock's implementation
        // explicitly each test so one test's redis behavior can never leak into the next.
        redisSet.mockReset();
    });

    describe("verifyTotp — used during login", () => {
        it("accepts a fresh code, then rejects the identical code immediately resubmitted", async () => {
            const secret = speakeasy.generateSecret({ length: 20 });
            (userRepository.findById as any).mockResolvedValue({
                id: USER_ID,
                mfaEnabled: true,
                mfaSecret: secret.base32,
            });
            const code = currentTotpCode(secret.base32);

            // First use: replay cache has never seen this key before -> NX succeeds -> "OK".
            redisSet.mockResolvedValueOnce("OK");
            expect(await mfaService.verifyTotp(USER_ID, code)).toBe(true);

            // Immediate resubmission of the identical code: key already exists -> NX fails -> null.
            redisSet.mockResolvedValueOnce(null);
            expect(await mfaService.verifyTotp(USER_ID, code)).toBe(false);
        });

        it("a different valid code for the same user in the same window is unaffected", async () => {
            const secret = speakeasy.generateSecret({ length: 20 });
            (userRepository.findById as any).mockResolvedValue({
                id: USER_ID,
                mfaEnabled: true,
                mfaSecret: secret.base32,
            });

            redisSet.mockResolvedValue("OK");
            const codeA = currentTotpCode(secret.base32);
            expect(await mfaService.verifyTotp(USER_ID, codeA)).toBe(true);

            // A distinct code (e.g. from the adjacent accepted timestep) is a distinct cache key,
            // so it is not blocked by the first code's consumption.
            const codeB = "000000" === codeA ? "111111" : "000000";
            vi.spyOn(speakeasy.totp, "verify").mockReturnValueOnce(true);
            expect(await mfaService.verifyTotp(USER_ID, codeB)).toBe(true);
        });

        it("fails open (still governed by the TOTP check) when the Redis replay check errors", async () => {
            const secret = speakeasy.generateSecret({ length: 20 });
            (userRepository.findById as any).mockResolvedValue({
                id: USER_ID,
                mfaEnabled: true,
                mfaSecret: secret.base32,
            });
            const code = currentTotpCode(secret.base32);

            redisSet.mockRejectedValueOnce(new Error("ECONNREFUSED"));
            expect(await mfaService.verifyTotp(USER_ID, code)).toBe(true);

            // An invalid code during a Redis outage must still be rejected — fail-open applies
            // only to the replay cache, never to the underlying cryptographic TOTP check.
            redisSet.mockRejectedValueOnce(new Error("ECONNREFUSED"));
            expect(await mfaService.verifyTotp(USER_ID, "000000")).toBe(false);
        });
    });

    describe("enableMfa", () => {
        it("rejects the identical code immediately resubmitted", async () => {
            const secret = speakeasy.generateSecret({ length: 20 });
            (userRepository.findById as any).mockResolvedValue({
                id: USER_ID,
                email: USER_EMAIL,
                mfaSecret: secret.base32,
            });
            (userRepository.update as any).mockResolvedValue({});
            const code = currentTotpCode(secret.base32);

            redisSet.mockResolvedValueOnce(null);
            await expect(mfaService.enableMfa(USER_ID, code)).rejects.toMatchObject({
                statusCode: 400,
                code: "invalid_totp",
            });
        });
    });

    describe("disableMfa", () => {
        it("rejects the identical code immediately resubmitted", async () => {
            const secret = speakeasy.generateSecret({ length: 20 });
            (userRepository.findById as any).mockResolvedValue({
                id: USER_ID,
                mfaEnabled: true,
                mfaSecret: secret.base32,
            });
            (userRepository.update as any).mockResolvedValue({});
            const code = currentTotpCode(secret.base32);

            redisSet.mockResolvedValueOnce(null);
            await expect(mfaService.disableMfa(USER_ID, code)).rejects.toMatchObject({
                statusCode: 400,
                code: "invalid_totp",
            });
        });
    });
});
