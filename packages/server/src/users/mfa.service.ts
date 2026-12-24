import speakeasy from "speakeasy";
import qrcode from "qrcode";
import crypto from "crypto";
import bcrypt from "bcrypt";
import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";
import { userRepository } from "./user.repository.js";
import { AppError } from "../middleware/error.middleware.js";
import { forLog } from "../lib/sanitize.js";
import { encryptionService } from "../lib/encryption.service.js";
import { securityPolicyService } from "../oauth/services/security-policy.service.js";

const BACKUP_CODE_COUNT = 10;
const BACKUP_CODE_SALT_ROUNDS = 10;

// Same-timestep replay prevention (Finding MFA-02, Ticket SEC-028) — speakeasy.totp.verify is
// stateless: a captured valid code could otherwise be resubmitted (e.g. by an attacker who
// intercepted it) and re-verified successfully at every one of the three call sites below,
// for as long as it remains inside its ±1-step (~90s) acceptance window. TTL matches that
// window plus a small margin, so the cache entry naturally expires no later than the code
// itself would have stopped being cryptographically valid anyway.
const TOTP_REPLAY_TTL_SECONDS = 90;

// Redis-backed short-TTL "used code" cache, keyed by userId + the exact code — reuses Redis's
// existing role for ephemeral state elsewhere in this codebase rather than adding a persistent
// DB column, per the ticket's own recommendation. Returns false (reject) only when this exact
// code was already consumed for this user within the window; returns true (accept) otherwise,
// including when Redis itself errors — an explicit, deliberate product decision (not this
// ticket's default) that MFA availability must not hinge on this secondary replay cache: the
// primary secret-based TOTP check has already passed by the time this runs, so a Redis outage
// degrades this one defense-in-depth layer rather than locking out every MFA-enabled account
// (contrast with rate-limit.middleware.ts's fail-closed choice for a different tradeoff).
// Logged distinctly in both outcomes so a replay spike (possible credential interception) and a
// Redis-availability problem affecting this specific protection are each visible, not silent.
async function isFreshTotpCode(userId: string, totpCode: string): Promise<boolean> {
    const key = `mfa:used-totp:${userId}:${totpCode}`;

    try {
        // Atomic check-and-set: NX = only set if absent, EX = TTL in seconds. ioredis resolves
        // to "OK" when the key was set (fresh code) or null when it already existed (replay) —
        // there is no separate read-then-write race window.
        const result = await redis.set(key, "1", "EX", TOTP_REPLAY_TTL_SECONDS, "NX");

        if (result === null) {
            console.warn(`[totp-replay-rejected] user=${forLog(userId)}`);
            return false;
        }

        return true;
    } catch (err) {
        // One string, no format arguments: user data must never be read as a console format string.
        console.error(
            `[totp-replay-check-failed] user=${forLog(userId)} redis error: ${forLog(err instanceof Error ? err.message : err)}`
        );
        return true;
    }
}

// TOTP secrets are encrypted at rest (AES-256-GCM via encryptionService), matching the pattern
// already used for ApplicationOAuthProvider.providerClientSecretEnc and SigningKey.privateKey —
// see docs/security/AUTHENTICATION-SESSION-REVIEW.md Finding MFA-01 /
// docs/security/SECURITY-REMEDIATION-BACKLOG.md Ticket SEC-017. Storage format matches the same
// `iv:authTag:ciphertext` convention used by client-oauth-provider.service.ts.
//
// unpackMfaSecret supports BOTH formats during the migration window: a legacy plaintext base32
// secret (RFC 4648 base32 alphabet — A-Z2-7 — never contains a colon) is returned as-is; an
// encrypted value (always exactly two colons) is decrypted. This dual-read path must remain in
// place until scripts/migrate-mfa-secrets.ts has been run to completion in every environment and
// confirmed to have migrated every row — do not remove the plaintext branch before then, or any
// user who enrolled before the migration ran would fail TOTP verification.
export function packMfaSecret(plainBase32Secret: string): string {
    const { encrypted, iv, authTag } = encryptionService.encrypt(plainBase32Secret);
    return `${iv}:${authTag}:${encrypted}`;
}

export function isEncryptedMfaSecret(stored: string): boolean {
    return stored.split(":").length === 3;
}

export function unpackMfaSecret(stored: string): string {
    if (!isEncryptedMfaSecret(stored)) {
        // Legacy plaintext row, not yet migrated by scripts/migrate-mfa-secrets.ts.
        return stored;
    }
    const [iv, authTag, encrypted] = stored.split(":");
    return encryptionService.decrypt(encrypted, iv, authTag);
}

export const mfaService = {
    // Setup, generate secret + QR code
    async setupMfa(userId: string): Promise<{ qrCode: string; secret: string }> {
        const user = await userRepository.findById(userId);

        if (!user) {
            throw new AppError(404, "user_not_found", "User not found");
        }

        const secret = speakeasy.generateSecret({
            name: `Oauth2 Server (${user.email})`,
            issuer: "Oauth2 Server",
            length: 20,
        });

        // Store secret temporarily, not enabled until verified. Encrypted at rest — see
        // packMfaSecret above.
        await userRepository.update(userId, { mfaSecret: packMfaSecret(secret.base32.toLocaleUpperCase()) });

        const qrCode = await qrcode.toDataURL(secret.otpauth_url!);

        return { qrCode, secret: secret.base32 };
    },

    // Enable, verify first TOTP code then activate
    async enableMfa(userId: string, totpCode: string): Promise<string[]> {
        const user = await userRepository.findById(userId);

        if (!user || !user.mfaSecret) {
            throw new AppError(400, "mfa_not_setup", "MFA setup not initiated");
        }

        const valid = speakeasy.totp.verify({
            secret: unpackMfaSecret(user.mfaSecret).toUpperCase(),
            encoding: "base32",
            token: totpCode,
            window: 1,
            algorithm: "sha1", // ← Explicitly add this - Google Authenticator uses SHA1
        });

        if (!valid) {
            throw new AppError(400, "invalid_totp", "Invalid TOTP Code");
        }

        if (!(await isFreshTotpCode(userId, totpCode))) {
            // Same generic error as an invalid code — a distinct response here would let an
            // attacker distinguish "wrong code" from "right code, already used" (see the
            // detailed logging inside isFreshTotpCode for where that distinction is preserved).
            throw new AppError(400, "invalid_totp", "Invalid TOTP Code");
        }

        await userRepository.update(userId, { mfaEnabled: true });

        // Generate backup codes
        const backupCodes = await this.generateBackupCodes(userId);
        return backupCodes;
    },

    // Disable
    async disableMfa(userId: string, totpCode: string): Promise<void> {
        const user = await userRepository.findById(userId);

        if (!user || !user.mfaEnabled) {
            throw new AppError(400, "mfa_not_enabled", "MFA is not enabled");
        }

        const valid = speakeasy.totp.verify({
            secret: unpackMfaSecret(user.mfaSecret!),
            encoding: "base32",
            token: totpCode,
            window: 1,
        });

        if (!valid) {
            throw new AppError(400, "invalid_totp", "Invalid TOTP code");
        }

        if (!(await isFreshTotpCode(userId, totpCode))) {
            throw new AppError(400, "invalid_totp", "Invalid TOTP code");
        }

        // Finding MFA-04 / Ticket SEC-031: block removal outright if it would leave the user
        // non-compliant with a REQUIRED mfa policy on some Application they have an active OAuth
        // relationship with (rather than relying solely on the reactive re-enrollment prompt at
        // that Application's next login). Checked only after proving current possession above,
        // so this never weakens the possession requirement — it can only add a new rejection
        // reason on top of it.
        if (await securityPolicyService.hasActiveRequiredMfaDependency(userId)) {
            throw new AppError(
                409,
                "mfa_required_by_policy",
                "MFA cannot be disabled while a connected application requires it. Enroll an alternative compliant method (e.g. a passkey) first."
            );
        }

        await userRepository.update(userId, {
            mfaEnabled: false,
            mfaSecret: null,
        });

        await prisma.mfaBackupCode.deleteMany({ where: { userId } });
    },

    // Verify TOTP during login
    async verifyTotp(userId: string, totpCode: string): Promise<boolean> {
        const user = await userRepository.findById(userId);

        if (!user || !user.mfaEnabled || !user.mfaSecret) {
            return false;
        }

        const valid = speakeasy.totp.verify({
            secret: unpackMfaSecret(user.mfaSecret).toUpperCase(),
            encoding: "base32",
            token: totpCode,
            window: 1,
            algorithm: "sha1",
        });

        if (!valid) {
            return false;
        }

        return isFreshTotpCode(userId, totpCode);
    },

    // Verify backup code
    async verifyBackupCode(userId: string, code: string): Promise<boolean> {
        const backupCodes = await prisma.mfaBackupCode.findMany({
            where: { userId, used: false },
        });

        for (const stored of backupCodes) {
            const match = await bcrypt.compare(code, stored.codeHash);

            if (match) {
                // Atomic single-use consumption (Finding MFA-03, Ticket SEC-029) — same pattern
                // as authorization-code.service.ts (SEC-007): the conditional `where: { used:
                // false }` makes the flip-to-used a single atomic statement, closing the
                // read-then-write race where two concurrent requests presenting the same valid
                // code could both pass the bcrypt.compare loop above before either write
                // committed. `count === 0` means a concurrent request already consumed this
                // exact code between our read and this write — treated as "no match", the same
                // outcome as if the code had never matched at all.
                const result = await prisma.mfaBackupCode.updateMany({
                    where: { id: stored.id, used: false },
                    data: { used: true },
                });

                if (result.count === 0) {
                    return false;
                }

                return true;
            }
        }

        return false;
    },

    // Generate backup codes
    async generateBackupCodes(userId: string): Promise<string[]> {
        // Delete old backup codes
        await prisma.mfaBackupCode.deleteMany({ where: { userId } });

        const codes: string[] = [];

        for (let i = 0; i < BACKUP_CODE_COUNT; i++) {
            const code = crypto.randomBytes(5).toString("hex").toUpperCase();
            codes.push(code);
        }

        const hashed = await Promise.all(
            codes.map(async (code) => ({
                userId,
                codeHash: await bcrypt.hash(code, BACKUP_CODE_SALT_ROUNDS),
            }))
        );

        await prisma.mfaBackupCode.createMany({ data: hashed });

        return codes;
    },
};
