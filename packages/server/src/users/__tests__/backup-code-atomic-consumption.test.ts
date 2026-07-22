import "dotenv/config";
import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding MFA-03 / Ticket SEC-029
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, verifyBackupCode fetched all unused codes, bcrypt.compare'd in a loop, then
 * performed a separate, unconditional prisma.mfaBackupCode.update({ data: { used: true } }) with
 * no guard tying the write back to the still-unused state observed at read time — the same
 * read-then-write TOCTOU pattern already fixed for authorization codes (SEC-007). Two concurrent
 * requests presenting the same valid backup code could both pass the comparison loop before
 * either write committed, both being treated as successful authentication.
 *
 * This suite drives an in-memory prisma.mfaBackupCode mock whose updateMany actually evaluates
 * the `where: { id, used: false }` conditional against mutable stored state (not a bare stubbed
 * return value), so it proves the atomic-consumption guard itself, not just that some boolean
 * was returned. The ticket's own required test — fire two concurrent verifications of the same
 * valid code, assert exactly one succeeds — is covered directly via Promise.all.
 */

const CODE = "ABCDE12345";
const CODE_HASH = "$2b$10$soMWc9obsSIhuv6wm9YN3OBG9ldX.JWrGyVXpAnrIaFHIwNXIs1YO"; // bcrypt.hashSync(CODE, 10)
const USER_ID = "user-1";

let storedCode: { id: string; userId: string; codeHash: string; used: boolean };

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        mfaBackupCode: {
            findMany: vi.fn(({ where }: any) =>
                Promise.resolve(
                    storedCode.userId === where.userId && storedCode.used === where.used ? [storedCode] : []
                )
            ),
            // Mirrors the real conditional-update pattern: only flips used when the row is still
            // in the state the caller expects (used: false) — the DB-level guard against a
            // concurrent winner having already consumed this row.
            updateMany: vi.fn(({ where, data }: any) => {
                if (where.id === storedCode.id && where.used === false && storedCode.used === false) {
                    storedCode.used = data.used;
                    return Promise.resolve({ count: 1 });
                }
                return Promise.resolve({ count: 0 });
            }),
            update: vi.fn(),
            deleteMany: vi.fn(),
            createMany: vi.fn(),
        },
    },
}));

vi.mock("../user.repository.js", () => ({
    userRepository: { findById: vi.fn(), update: vi.fn() },
}));

vi.mock("../../lib/redis.js", () => ({
    redis: { set: vi.fn().mockResolvedValue("OK") },
}));

import { mfaService } from "../mfa.service.js";
import { prisma } from "../../lib/prisma.js";

describe("MFA backup-code consumption is atomic (SEC-029 / MFA-03)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        storedCode = { id: "backup-code-1", userId: USER_ID, codeHash: CODE_HASH, used: false };
    });

    it("two concurrent verifications of the same valid code: exactly one succeeds", async () => {
        const [first, second] = await Promise.all([
            mfaService.verifyBackupCode(USER_ID, CODE),
            mfaService.verifyBackupCode(USER_ID, CODE),
        ]);

        const successes = [first, second].filter(Boolean);
        expect(successes).toHaveLength(1);
        expect(storedCode.used).toBe(true);
    });

    it("the underlying write is conditional on used: false, not a bare unconditional update", async () => {
        await mfaService.verifyBackupCode(USER_ID, CODE);

        expect(prisma.mfaBackupCode.updateMany).toHaveBeenCalledWith({
            where: { id: storedCode.id, used: false },
            data: { used: true },
        });
    });

    it("a code already consumed before this call starts is rejected, not just a concurrent race", async () => {
        storedCode.used = true;

        const result = await mfaService.verifyBackupCode(USER_ID, CODE);

        expect(result).toBe(false);
        expect(prisma.mfaBackupCode.updateMany).not.toHaveBeenCalled();
    });

    it("a wrong code is rejected and never attempts a write", async () => {
        const result = await mfaService.verifyBackupCode(USER_ID, "WRONGCODE1");

        expect(result).toBe(false);
        expect(prisma.mfaBackupCode.updateMany).not.toHaveBeenCalled();
    });
});
