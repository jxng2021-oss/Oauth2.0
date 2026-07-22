import { describe, it, expect, vi, beforeEach } from "vitest";
import speakeasy from "speakeasy";

/**
 * Regression coverage for Finding MFA-01 / Ticket SEC-017
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, User.mfaSecret was stored as a plain base32 string with no encryption at all,
 * despite a stale schema comment claiming otherwise — a database-read compromise would directly
 * yield usable TOTP secrets for every enrolled user. This suite covers: (1) the raw
 * pack/unpack round-trip using the real encryptionService (no mocking — packages/server/.env
 * already provides a valid KEY_ENCRYPTION_KEY, loaded automatically the moment env.ts is
 * imported transitively); (2) that setupMfa now stores an encrypted value, never the raw
 * secret; (3) that a freshly-encrypted secret still verifies correctly end-to-end through
 * enableMfa/verifyTotp/disableMfa; (4) the migration-correctness requirement — a user whose row
 * still holds a legacy *plaintext* secret (simulating a pre-migration row, before
 * scripts/migrate-mfa-secrets.ts has run) can still successfully complete MFA verification via
 * the dual-read fallback in unpackMfaSecret.
 */

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        mfaBackupCode: {
            deleteMany: vi.fn(),
            findMany: vi.fn(),
            createMany: vi.fn(),
            update: vi.fn(),
        },
        userConsent: {
            findFirst: vi.fn().mockResolvedValue(null),
        },
    },
}));

vi.mock("../user.repository.js", () => ({
    userRepository: {
        findById: vi.fn(),
        update: vi.fn(),
    },
}));

// SEC-031's policy-dependency check (disableMfa) is exercised separately in
// mfa-disable-policy-gate.test.ts — stubbed here to "no dependency" so this file's disableMfa
// tests keep exercising only their own concern (encrypted-secret round-tripping).
vi.mock("../../passkeys/passkey.repository.js", () => ({
    passkeyRepository: { countByUserId: vi.fn().mockResolvedValue(0) },
}));

// SEC-028's replay cache treats every call here as fresh (each test uses its own code and calls
// each mfaService method at most once), so a bare "always allow" stub preserves this file's prior
// behavior; replay-specific behavior is covered separately in totp-replay-prevention.test.ts.
vi.mock("../../lib/redis.js", () => ({
    redis: { set: vi.fn().mockResolvedValue("OK") },
}));

import { mfaService, packMfaSecret, unpackMfaSecret, isEncryptedMfaSecret } from "../mfa.service.js";
import { userRepository } from "../user.repository.js";

const USER_ID = "user-1";
const USER_EMAIL = "test@example.com";

function currentTotpCode(base32Secret: string): string {
    return speakeasy.totp({ secret: base32Secret, encoding: "base32", algorithm: "sha1" });
}

describe("MFA secret encryption at rest (SEC-017 / MFA-01)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe("packMfaSecret / unpackMfaSecret / isEncryptedMfaSecret — pure round-trip", () => {
        it("encrypts a plaintext base32 secret into a non-reversible-by-inspection format", () => {
            const plain = "JBSWY3DPEHPK3PXP"; // a valid-looking base32 TOTP secret
            const packed = packMfaSecret(plain);

            // The stored value must never itself be the plain, directly-usable-by-a-TOTP-generator
            // secret — this is the core regression this ticket closes.
            expect(packed).not.toBe(plain);
            expect(isEncryptedMfaSecret(packed)).toBe(true);
            expect(isEncryptedMfaSecret(plain)).toBe(false);
        });

        it("round-trips correctly: unpack(pack(secret)) === secret", () => {
            const plain = "JBSWY3DPEHPK3PXP";
            const packed = packMfaSecret(plain);
            expect(unpackMfaSecret(packed)).toBe(plain);
        });

        it("uses a fresh random IV per call — encrypting the same secret twice yields different ciphertext", () => {
            const plain = "JBSWY3DPEHPK3PXP";
            const first = packMfaSecret(plain);
            const second = packMfaSecret(plain);
            expect(first).not.toBe(second);
            // ...but both still decrypt to the same original value.
            expect(unpackMfaSecret(first)).toBe(plain);
            expect(unpackMfaSecret(second)).toBe(plain);
        });

        it("dual-read fallback: a legacy plaintext value (no colons) passes through unpackMfaSecret unchanged", () => {
            const legacyPlain = "JBSWY3DPEHPK3PXP";
            expect(unpackMfaSecret(legacyPlain)).toBe(legacyPlain);
        });

        it("rejects a tampered ciphertext (fails closed, does not silently return garbage as a usable secret)", () => {
            const plain = "JBSWY3DPEHPK3PXP";
            const packed = packMfaSecret(plain);
            const [iv, authTag, encrypted] = packed.split(":");
            const lastByte = encrypted.slice(-2);
            const flippedByte = lastByte === "00" ? "ff" : "00"; // guaranteed different from the original
            const tampered = `${iv}:${authTag}:${encrypted.slice(0, -2)}${flippedByte}`;
            expect(() => unpackMfaSecret(tampered)).toThrow();
        });
    });

    describe("mfaService.setupMfa — stores an encrypted value, never the raw secret", () => {
        it("never persists the plain base32 secret returned to the caller", async () => {
            (userRepository.findById as any).mockResolvedValue({ id: USER_ID, email: USER_EMAIL });
            (userRepository.update as any).mockResolvedValue({});

            const result = await mfaService.setupMfa(USER_ID);

            expect(userRepository.update).toHaveBeenCalledTimes(1);
            const [, updateData] = (userRepository.update as any).mock.calls[0];

            expect(updateData.mfaSecret).toBeDefined();
            expect(updateData.mfaSecret).not.toBe(result.secret);
            expect(updateData.mfaSecret).not.toBe(result.secret.toUpperCase());
            expect(isEncryptedMfaSecret(updateData.mfaSecret)).toBe(true);
        });
    });

    describe("mfaService.enableMfa / verifyTotp / disableMfa — full round-trip through an encrypted secret", () => {
        it("enableMfa succeeds against a freshly-encrypted secret with a real, valid TOTP code", async () => {
            const secret = speakeasy.generateSecret({ length: 20 });
            const encrypted = packMfaSecret(secret.base32.toUpperCase());

            (userRepository.findById as any).mockResolvedValue({ id: USER_ID, mfaSecret: encrypted });
            (userRepository.update as any).mockResolvedValue({});

            const code = currentTotpCode(secret.base32);
            const backupCodes = await mfaService.enableMfa(USER_ID, code);

            expect(backupCodes).toHaveLength(10);
            expect(userRepository.update).toHaveBeenCalledWith(USER_ID, { mfaEnabled: true });
        });

        it("verifyTotp succeeds against a freshly-encrypted secret with a real, valid TOTP code", async () => {
            const secret = speakeasy.generateSecret({ length: 20 });
            const encrypted = packMfaSecret(secret.base32.toUpperCase());

            (userRepository.findById as any).mockResolvedValue({
                id: USER_ID,
                mfaEnabled: true,
                mfaSecret: encrypted,
            });

            const code = currentTotpCode(secret.base32);
            expect(await mfaService.verifyTotp(USER_ID, code)).toBe(true);
        });

        it("verifyTotp rejects an invalid code against a freshly-encrypted secret", async () => {
            const secret = speakeasy.generateSecret({ length: 20 });
            const encrypted = packMfaSecret(secret.base32.toUpperCase());

            (userRepository.findById as any).mockResolvedValue({
                id: USER_ID,
                mfaEnabled: true,
                mfaSecret: encrypted,
            });

            expect(await mfaService.verifyTotp(USER_ID, "000000")).toBe(false);
        });

        it("disableMfa succeeds against a freshly-encrypted secret with a real, valid TOTP code", async () => {
            const secret = speakeasy.generateSecret({ length: 20 });
            const encrypted = packMfaSecret(secret.base32.toUpperCase());

            (userRepository.findById as any).mockResolvedValue({
                id: USER_ID,
                mfaEnabled: true,
                mfaSecret: encrypted,
            });
            (userRepository.update as any).mockResolvedValue({});

            const code = currentTotpCode(secret.base32);
            await mfaService.disableMfa(USER_ID, code);

            expect(userRepository.update).toHaveBeenCalledWith(USER_ID, { mfaEnabled: false, mfaSecret: null });
        });
    });

    describe("Migration-correctness: pre-migration (legacy plaintext) rows still verify correctly", () => {
        it("verifyTotp succeeds for a user whose row still holds a legacy plaintext secret", async () => {
            const secret = speakeasy.generateSecret({ length: 20 });
            const legacyPlaintextSecret = secret.base32.toUpperCase(); // NOT encrypted — simulates a pre-SEC-017 row

            (userRepository.findById as any).mockResolvedValue({
                id: USER_ID,
                mfaEnabled: true,
                mfaSecret: legacyPlaintextSecret,
            });

            const code = currentTotpCode(secret.base32);
            expect(await mfaService.verifyTotp(USER_ID, code)).toBe(true);
        });

        it("enableMfa succeeds for a user whose row still holds a legacy plaintext secret", async () => {
            const secret = speakeasy.generateSecret({ length: 20 });
            const legacyPlaintextSecret = secret.base32.toUpperCase();

            (userRepository.findById as any).mockResolvedValue({ id: USER_ID, mfaSecret: legacyPlaintextSecret });
            (userRepository.update as any).mockResolvedValue({});

            const code = currentTotpCode(secret.base32);
            const backupCodes = await mfaService.enableMfa(USER_ID, code);
            expect(backupCodes).toHaveLength(10);
        });

        it("disableMfa succeeds for a user whose row still holds a legacy plaintext secret", async () => {
            const secret = speakeasy.generateSecret({ length: 20 });
            const legacyPlaintextSecret = secret.base32.toUpperCase();

            (userRepository.findById as any).mockResolvedValue({
                id: USER_ID,
                mfaEnabled: true,
                mfaSecret: legacyPlaintextSecret,
            });
            (userRepository.update as any).mockResolvedValue({});

            const code = currentTotpCode(secret.base32);
            await mfaService.disableMfa(USER_ID, code);
            expect(userRepository.update).toHaveBeenCalledWith(USER_ID, { mfaEnabled: false, mfaSecret: null });
        });
    });
});
