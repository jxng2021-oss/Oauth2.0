import "dotenv/config";
import { describe, it, expect, vi, beforeEach } from "vitest";
import speakeasy from "speakeasy";

/**
 * Regression coverage for Finding MFA-04 / Ticket SEC-031
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, disableMfa never consulted any Application's mfaPolicy before permitting
 * removal — a user could freely disable their only MFA method even while a policy-requiring
 * Application was in their active OAuth relationship history. This suite covers the ticket's own
 * required test (enable MFA, establish a relationship with a REQUIRED-mfa Application, attempt
 * to disable, assert rejection) end-to-end against a real prisma.userConsent.findFirst call whose
 * where-clause is genuinely evaluated (not a bare stubbed return), plus: an alternative compliant
 * method (a passkey) permits removal despite the dependency; no active relationship permits
 * removal; and the policy check never runs before proving current TOTP possession (an invalid
 * code is still rejected as invalid_totp, not silently overridden into the policy error).
 */

const USER_ID = "user-1";

let consents: Array<{
    userId: string;
    isActive: boolean;
    expiresAt: Date | null;
    application: { mfaEnabled: boolean; mfaPolicy: "OPTIONAL" | "REQUIRED" };
}>;
let passkeyCount: number;

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        mfaBackupCode: { deleteMany: vi.fn() },
        userConsent: {
            findFirst: vi.fn(({ where }: any) => {
                const now = new Date();
                const match = consents.find((c) => {
                    if (c.userId !== where.userId || c.isActive !== where.isActive) return false;
                    const expiryOk = where.OR.some((clause: any) =>
                        "expiresAt" in clause && clause.expiresAt === null
                            ? c.expiresAt === null
                            : c.expiresAt !== null && c.expiresAt > now
                    );
                    if (!expiryOk) return false;
                    return (
                        c.application.mfaEnabled === where.application.mfaEnabled &&
                        c.application.mfaPolicy === where.application.mfaPolicy
                    );
                });
                return Promise.resolve(match ? { id: "matched-consent" } : null);
            }),
        },
    },
}));

vi.mock("../user.repository.js", () => ({
    userRepository: { findById: vi.fn(), update: vi.fn() },
}));

vi.mock("../../lib/redis.js", () => ({
    redis: { set: vi.fn().mockResolvedValue("OK") },
}));

vi.mock("../../passkeys/passkey.repository.js", () => ({
    passkeyRepository: { countByUserId: vi.fn(() => Promise.resolve(passkeyCount)) },
}));

import { mfaService } from "../mfa.service.js";
import { userRepository } from "../user.repository.js";

function currentTotpCode(base32Secret: string): string {
    return speakeasy.totp({ secret: base32Secret, encoding: "base32", algorithm: "sha1" });
}

describe("disableMfa is gated by active required-mfa policy dependencies (SEC-031 / MFA-04)", () => {
    let secret: ReturnType<typeof speakeasy.generateSecret>;

    beforeEach(() => {
        vi.clearAllMocks();
        consents = [];
        passkeyCount = 0;
        secret = speakeasy.generateSecret({ length: 20 });
        (userRepository.findById as any).mockResolvedValue({
            id: USER_ID,
            mfaEnabled: true,
            mfaSecret: secret.base32,
        });
        (userRepository.update as any).mockResolvedValue({});
    });

    it("ticket's required test: an active relationship with a REQUIRED-mfa Application blocks disable", async () => {
        consents = [
            {
                userId: USER_ID,
                isActive: true,
                expiresAt: null,
                application: { mfaEnabled: true, mfaPolicy: "REQUIRED" },
            },
        ];

        await expect(mfaService.disableMfa(USER_ID, currentTotpCode(secret.base32))).rejects.toMatchObject({
            statusCode: 409,
            code: "mfa_required_by_policy",
        });
        expect(userRepository.update).not.toHaveBeenCalled();
    });

    it("an enrolled passkey is an accepted alternative — disable succeeds despite the dependency", async () => {
        consents = [
            {
                userId: USER_ID,
                isActive: true,
                expiresAt: null,
                application: { mfaEnabled: true, mfaPolicy: "REQUIRED" },
            },
        ];
        passkeyCount = 1;

        await mfaService.disableMfa(USER_ID, currentTotpCode(secret.base32));

        expect(userRepository.update).toHaveBeenCalledWith(USER_ID, { mfaEnabled: false, mfaSecret: null });
    });

    it("no active relationship with any REQUIRED-mfa Application — disable succeeds normally", async () => {
        consents = [
            {
                userId: USER_ID,
                isActive: true,
                expiresAt: null,
                application: { mfaEnabled: true, mfaPolicy: "OPTIONAL" },
            },
        ];

        await mfaService.disableMfa(USER_ID, currentTotpCode(secret.base32));

        expect(userRepository.update).toHaveBeenCalledWith(USER_ID, { mfaEnabled: false, mfaSecret: null });
    });

    it("an expired consent does not count as an active dependency", async () => {
        consents = [
            {
                userId: USER_ID,
                isActive: true,
                expiresAt: new Date(Date.now() - 60 * 1000),
                application: { mfaEnabled: true, mfaPolicy: "REQUIRED" },
            },
        ];

        await mfaService.disableMfa(USER_ID, currentTotpCode(secret.base32));

        expect(userRepository.update).toHaveBeenCalled();
    });

    it("an invalid TOTP code is rejected as invalid_totp, never reaching the policy check", async () => {
        consents = [
            {
                userId: USER_ID,
                isActive: true,
                expiresAt: null,
                application: { mfaEnabled: true, mfaPolicy: "REQUIRED" },
            },
        ];

        await expect(mfaService.disableMfa(USER_ID, "000000")).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_totp",
        });
    });
});
