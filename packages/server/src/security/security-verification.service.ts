import crypto from "crypto";
import { redis } from "../lib/redis.js";
import { AppError } from "../middleware/error.middleware.js";
import { emailService } from "../email/email.service.js";

// Gates security-sensitive self-service actions (enabling MFA, registering a passkey) behind
// a 6-digit code emailed to the account owner — proves whoever clicked "+" actually has access
// to the account's inbox, not just an active dashboard session. Mirrors the signup verification
// code pattern in user.service.ts (Redis, SHA-256 hash, attempt limit, single use).
export type SecurityAction = "mfa_enable" | "passkey_register" | "passkey_remove";

const CODE_PREFIX = "security-otp:";
const CODE_TTL_SECONDS = 10 * 60;
const VERIFIED_PREFIX = "security-otp-verified:";
// Window to actually finish the gated action (scan the QR / complete the passkey ceremony)
// after the code is confirmed, before having to verify again. Generous because the passkey
// ceremony itself (native OS prompt, security key insertion, cross-device QR) can take a while.
const VERIFIED_TTL_SECONDS = 15 * 60;
const MAX_ATTEMPTS = 5;

const ACTION_LABELS: Record<SecurityAction, string> = {
    mfa_enable: "enabling two-factor authentication",
    passkey_register: "adding a passkey",
    // Finding PASSKEY-03 / Ticket SEC-035 — removal gated by the same step-up flow as
    // registration, so a stolen (but not otherwise-compromised) session alone can't strip a
    // victim's passkey-based authentication.
    passkey_remove: "removing a passkey",
};

interface PendingCode {
    codeHash: string;
    attempts: number;
}

function codeKey(userId: string, action: SecurityAction): string {
    return `${CODE_PREFIX}${action}:${userId}`;
}

function verifiedKey(userId: string, action: SecurityAction): string {
    return `${VERIFIED_PREFIX}${action}:${userId}`;
}

function generateCode(): string {
    return crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
}

function hashCode(code: string): string {
    return crypto.createHash("sha256").update(code).digest("hex");
}

export const securityVerificationService = {

    async requestCode(userId: string, email: string, action: SecurityAction): Promise<void> {

        const code = generateCode();
        const pending: PendingCode = { codeHash: hashCode(code), attempts: 0 };

        await redis.setex(codeKey(userId, action), CODE_TTL_SECONDS, JSON.stringify(pending));
        await emailService.sendSecurityActionCode(email, code, ACTION_LABELS[action]);
    },

    async verifyCode(userId: string, action: SecurityAction, code: string): Promise<void> {

        const key = codeKey(userId, action);
        const raw = await redis.get(key);

        if (!raw) {
            throw new AppError(400, "code_expired", "This code has expired — request a new one");
        }

        const pending = JSON.parse(raw) as PendingCode;

        if (hashCode(code) !== pending.codeHash) {

            pending.attempts += 1;

            if (pending.attempts >= MAX_ATTEMPTS) {
                await redis.del(key);
                throw new AppError(400, "too_many_attempts", "Too many incorrect attempts — request a new code");
            }

            await redis.setex(key, CODE_TTL_SECONDS, JSON.stringify(pending));
            throw new AppError(400, "invalid_code", "Incorrect verification code");
        }

        await redis.del(key);
        await redis.setex(verifiedKey(userId, action), VERIFIED_TTL_SECONDS, "1");
    },

    // Consumed (single-use) by the actual setup endpoint it's gating — throws if this action
    // hasn't just been confirmed via its emailed code.
    async consumeVerification(userId: string, action: SecurityAction): Promise<void> {

        const key = verifiedKey(userId, action);
        const verified = await redis.get(key);

        if (!verified) {
            throw new AppError(403, "verification_required", "Please verify the code we emailed you first");
        }

        await redis.del(key);
    },
};
