import bcrypt from "bcrypt"
import crypto from "crypto"
import { userRepository } from "./user.repository.js"
import { AppError } from "../middleware/error.middleware.js"
import { prisma } from "../lib/prisma.js"
import { redis } from "../lib/redis.js"
import type { User } from "../generated/prisma/client.js"
import { auditService } from "../audit/audit.service.js"
import { emailService } from "../email/email.service.js"
import { passwordValidator } from "../password/password.service.js"
import { workspaceService } from "../workspaces/workspace.service.js"
import { metricsService } from "../metrics/metrics.service.js"
import { securityRevocationService } from "../security/security-revocation.service.js"

const SALT_ROUNDS = 12;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MINUTES = 30;
// Device/IP-consistency signal (Finding AUTH-05, Ticket SEC-025): failed attempts from a single
// source IP lock out at the normal threshold (matches a legitimate user mistyping their own
// password from their usual device) — but once failures start arriving from more than one
// distinct IP, that's the signature of a distributed attacker spraying guesses across sources
// specifically to stay under the per-IP rate limiter while still reaching the account-level
// threshold. Requiring 3x the attempts in that case raises the bar materially without touching
// the legitimate-user experience at all (their attempts almost never span multiple IPs).
const DISTRIBUTED_ATTEMPT_THRESHOLD = MAX_FAILED_ATTEMPTS * 3;
// Login timing side-channel (Finding AUTH-06, Ticket SEC-026): the "user not found" branch
// previously returned immediately with no bcrypt call, while the "wrong password" branch always
// ran a real bcrypt.compare — a measurable latency gap an attacker could use to enumerate valid
// email addresses via response-timing analysis alone, without ever seeing a different response
// body. This is a fixed, precomputed hash (bcrypt.hash of an arbitrary placeholder, cost factor
// matching SALT_ROUNDS above) compared against on the not-found path — never a hash of any real
// credential, and never intended to actually match; its only purpose is to make both failure
// branches incur comparable bcrypt cost.
// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_password -- the dummy hash described above, not a credential
const DUMMY_PASSWORD_HASH = "$2b$12$Wg4KqEQKkXgYHkfcw9zRZeyQpK.ZakSlUGqDV7d7NYZh4Mht2cWe6";

// Signup is two-step: startSignup validates everything and stashes the pending account
// (already-hashed password included) in Redis under this key, keyed by email, then emails a
// 6-digit code. No User row exists until verifySignupCode confirms the code — so it's
// impossible for an account to end up in the database with an unverified email.
const SIGNUP_PENDING_PREFIX = "signup:pending:";
const SIGNUP_CODE_TTL_SECONDS = 15 * 60;
const MAX_SIGNUP_CODE_ATTEMPTS = 5;

interface PendingSignup {
    username: string;
    passwordHash: string;
    givenName?: string;
    familyName?: string;
    codeHash: string;
    attempts: number;
}

function pendingSignupKey(email: string): string {
    return `${SIGNUP_PENDING_PREFIX}${email.toLowerCase()}`;
}

function generateSignupCode(): string {
    return crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
}

function hashSignupCode(code: string): string {
    return crypto.createHash("sha256").update(code).digest("hex");
}

export const userServices = {

    // Step 1 of signup: validate everything up front (uniqueness, password strength), hash
    // the password, and stash it all in Redis under the pending signup key — nothing is
    // written to the database yet. Emails a 6-digit code the user must confirm via
    // verifySignupCode before the account actually gets created.
    async startSignup(data: {
        email: string;
        username: string;
        password: string;
        givenName?: string;
        familyName?: string;
    }): Promise<void> {

        const [existingEmail, existingUsername] = await Promise.all([
            userRepository.findByEmail(data.email),
            userRepository.findByUserName(data.username),
        ]);

        if (existingEmail) {
            throw new AppError(409, "email_taken", "Email is already registered");
        }

        if (existingUsername) {
            throw new AppError(409, "username_taken", "Username is already taken");
        }

        const pwnedCheck = await passwordValidator.validate(data.password, [data.email, data.username]);

        if (!pwnedCheck.isValid) {
            throw new AppError(400, "weak_password", `${pwnedCheck.reason}`);
        }

        const passwordHash = await bcrypt.hash(data.password, SALT_ROUNDS);
        const code = generateSignupCode();

        const pending: PendingSignup = {
            username: data.username,
            passwordHash,
            givenName: data.givenName,
            familyName: data.familyName,
            codeHash: hashSignupCode(code),
            attempts: 0,
        };

        await redis.setex(pendingSignupKey(data.email), SIGNUP_CODE_TTL_SECONDS, JSON.stringify(pending));
        await emailService.sendSignupVerificationCode(data.email, code);
    },

    // Re-sends a fresh code for an in-progress signup (e.g. the first email got lost or
    // expired), resetting the attempt counter. The pending account data itself is untouched.
    async resendSignupCode(email: string): Promise<void> {

        const key = pendingSignupKey(email);
        const raw = await redis.get(key);

        if (!raw) {
            throw new AppError(400, "signup_not_found", "No pending signup found for this email — please sign up again");
        }

        const pending = JSON.parse(raw) as PendingSignup;
        const code = generateSignupCode();

        pending.codeHash = hashSignupCode(code);
        pending.attempts = 0;

        await redis.setex(key, SIGNUP_CODE_TTL_SECONDS, JSON.stringify(pending));
        await emailService.sendSignupVerificationCode(email, code);
    },

    // Step 2 of signup: confirm the code and only now create the User row (already
    // email-verified, since the code just proved they control this inbox).
    async verifySignupCode(email: string, code: string): Promise<User> {

        const key = pendingSignupKey(email);
        const raw = await redis.get(key);

        if (!raw) {
            throw new AppError(400, "signup_expired", "Your verification code has expired — please sign up again");
        }

        const pending = JSON.parse(raw) as PendingSignup;

        if (hashSignupCode(code) !== pending.codeHash) {

            pending.attempts += 1;

            if (pending.attempts >= MAX_SIGNUP_CODE_ATTEMPTS) {
                await redis.del(key);
                throw new AppError(400, "too_many_attempts", "Too many incorrect attempts — please sign up again");
            }

            await redis.setex(key, SIGNUP_CODE_TTL_SECONDS, JSON.stringify(pending));
            throw new AppError(400, "invalid_code", "Incorrect verification code");
        }

        // Re-check uniqueness — someone else could have taken this email/username while
        // this signup was pending.
        const [existingEmail, existingUsername] = await Promise.all([
            userRepository.findByEmail(email),
            userRepository.findByUserName(pending.username),
        ]);

        if (existingEmail) {
            await redis.del(key);
            throw new AppError(409, "email_taken", "Email is already registered");
        }

        if (existingUsername) {
            await redis.del(key);
            throw new AppError(409, "username_taken", "Username is already taken");
        }

        const user = await userRepository.create({
            email,
            username: pending.username,
            passwordHash: pending.passwordHash,
            givenName: pending.givenName,
            familyName: pending.familyName,
            emailVerified: true,
        });

        // Every new account starts with a "Personal" workspace, defaulted to the dev stage.
        // Dashboard logins are signed by the single global AuthCore system client
        // (see systemClientService), not a per-user one.
        await workspaceService.createPersonalWorkspace(user.id);

        await redis.del(key);

        return user;
    },

    // Login
    async validateCredentials(
        email: string,
        password: string,
        ip?: string,
        userAgent?: string
    ): Promise<User> {

        const user = await userRepository.findByEmail(email);

        if (!user) {
            // Timing side-channel closure (Finding AUTH-06, Ticket SEC-026) — runs a real bcrypt
            // comparison (against a fixed dummy hash, never a real credential) so this branch
            // costs comparable latency to the wrong-password branch below, rather than returning
            // near-instantly and letting response timing alone reveal whether the email exists.
            await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
            throw new AppError(401, "invalid_credentials", "Invalid email or password");
        }

        if (!user.isActive) {
            throw new AppError(403, "account_locked", "Account is deactivated");
        }

        // Check if account is locked 
        if (user.lockedUntil && user.lockedUntil > new Date()) {

            const minutesLeft = Math.ceil(
                (user.lockedUntil.getTime() - Date.now()) / 1000 / 60
            );

            throw new AppError(423, "account_locked", `Account locked. Try again in ${minutesLeft} minutes`);
        };

        const passwordMatch = await bcrypt.compare(password, user.passwordHash);

        if (!passwordMatch) {

            const updated = await userRepository.incrementFailedLogins(user.id, ip);

            // Device/IP-consistency signal (Finding AUTH-05, Ticket SEC-025) — see
            // DISTRIBUTED_ATTEMPT_THRESHOLD above for the reasoning.
            const distinctIpCount = new Set(updated.failedLoginIps.filter(Boolean)).size;
            const isDistributedPattern = distinctIpCount >= 2;
            const effectiveThreshold = isDistributedPattern ? DISTRIBUTED_ATTEMPT_THRESHOLD : MAX_FAILED_ATTEMPTS;

            if (updated.failedLoginAttempts >= effectiveThreshold) {

                const lockedUntil = new Date(
                    Date.now() + LOCK_DURATION_MINUTES * 60 * 1000
                );

                await userRepository.lockAccount(user.id, lockedUntil);

                const pattern = isDistributedPattern ? "distributed" : "single-source";
                auditService.logAccountLocked(user.id, ip, userAgent, {
                    pattern,
                    distinctIpCount,
                    failedAttempts: updated.failedLoginAttempts,
                });
                metricsService.incrementAccountLockout(pattern);
                throw new AppError(423, "account_locked", `Too many failed attempts. Account locked for ${LOCK_DURATION_MINUTES} minutes`);
            }

            auditService.logLoginFailed(user?.id, ip, userAgent, "invalid_password");
            throw new AppError(401, "invalid_credentials", "Invalid email or password");
        }

        // Reset failed attempts on successful login
        const wasLocked = !!user.lockedUntil;

        await userRepository.resetFailedLogin(user.id);

        if (wasLocked) {
            auditService.logAccountUnlocked(user.id, ip, userAgent);
        }

        return user;
    },

    async updateProfile(
        userId: string,
        data: {
            givenName?: string;
            familyName?: string;
            picture?: string;
        }
    ): Promise<User> {
        const user = await userRepository.findById(userId);

        if (!user) {
            throw new AppError(404, "user_not_found", "User not found");
        }

        return userRepository.update(userId, data);
    },

    // Password change
    async changePassword(
        userId: string,
        currentPassword: string,
        newPassword: string,
        ip?: string,
        userAgent?: string
    ): Promise<void> {

        const user = await userRepository.findById(userId);

        if (!user) {
            throw new AppError(404, "user_not_found", "User not found");
        }

        const match = await bcrypt.compare(currentPassword, user.passwordHash);

        if (!match) {
            throw new AppError(401, "invalid_credentials", "Current password is incorrect   ")
        }

        // Same strength/breach screening as startSignup (Finding AUTH-01, Ticket SEC-022) — a
        // password change previously had no floor at all, letting an account be downgraded to
        // a weak/known-breached password that would have been rejected at signup.
        const pwnedCheck = await passwordValidator.validate(newPassword, [user.email, user.username ?? ""]);

        if (!pwnedCheck.isValid) {
            throw new AppError(400, "weak_password", `${pwnedCheck.reason}`);
        }

        const newHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
        await userRepository.update(userId, { passwordHash: newHash });

        await this.revokeAllSecurityContext(userId, "password_change", ip, userAgent);
    },

    // Cascading revocation (Finding AUTH-03, Ticket SEC-024) — a user's own remediation action
    // (changing or resetting their own password) must actually terminate any attacker-held
    // session/token, not just update the password hash. Every UserSession, RefreshToken, and
    // outstanding AccessToken for this user is revoked unconditionally, including the one making
    // this very request — the more conservative/secure interpretation of "terminate any
    // attacker-held session"; a caller is expected to establish a fresh session/token set after
    // this completes, same as after any other forced logout. Delegates to the shared
    // securityRevocationService primitive (Finding SESSION-05, Ticket SEC-051), which
    // consolidates what used to be independent copies of this same logic here, in
    // internal-admin/users.service.ts's suspend(), and in session.controller.ts's self-service
    // "revoke all sessions" action.
    async revokeAllSecurityContext(
        userId: string,
        trigger: "password_change" | "password_reset",
        ip?: string,
        userAgent?: string
    ): Promise<void> {
        await securityRevocationService.revokeAllForUser(userId, trigger, ip, userAgent);
    },

    // Password reset
    async requestPasswordReset(email: string, ip?: string, userAgent?: string): Promise<string> {

        const user = await userRepository.findByEmail(email);

        auditService.logPasswordResetRequested(user?.id, ip, userAgent);

        // Always return success to prevent email enumeration
        if (!user) return "ok";

        if (!user.emailVerified) {

            const verificationToken = await this.createVerificationToken(user.id);
        
            // Send the VERIFICATION email instead of a RESET email
            await emailService.SendVerificationEmail(user.email, verificationToken);
            
            // Return a dummy value so the controller thinks a "reset" was initiated
            return "unverified_process_triggered";

        }

        const crypto = await import("crypto");
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");

        await prisma.passwordReset.create({
            data: {
                userId: user.id,
                tokenHash,
                expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hr
            },
        });

        // In production, email rawToken to the user
        // For now return it for testing

        await emailService.sendPasswordResetEmail(user.email, rawToken);
        
        return rawToken;
    },

    async createVerificationToken(userId: string): Promise<string> {
        const crypto = await import("crypto");
        // 1. Generate a secure random token
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
        
        // 2. Expires in 1 hour: what the verification email tells the user, and the same
        // lifetime as tokens from the verification controller.
        const expires = new Date(Date.now() + 60 * 60 * 1000);

        // 3. Save it to your Prisma VerificationToken table
        await prisma.verificationToken.create({
            data: {
                userId: userId,
                token: tokenHash,
                expiresAt: expires,
            },
        });

        return rawToken;
    },

    async resetPassword(token: string, newPassword: string, ip?: string, userAgent?: string): Promise<void> {

        const crypto = await import("crypto");;
        const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

        const reset = await prisma.passwordReset.findUnique({
            where: { tokenHash },
        });

        if (!reset || reset.used || reset.expiresAt < new Date()) {
            throw new AppError(400, "invalid_token", "Reset token is invalid or expired");
        }

        // Same strength/breach screening as startSignup/changePassword (Finding AUTH-01,
        // Ticket SEC-022) — a password reset previously had no floor at all.
        const user = await userRepository.findById(reset.userId);

        if (!user) {
            throw new AppError(404, "user_not_found", "User not found");
        }

        const pwnedCheck = await passwordValidator.validate(newPassword, [user.email, user.username ?? ""]);

        if (!pwnedCheck.isValid) {
            throw new AppError(400, "weak_password", `${pwnedCheck.reason}`);
        }

        const newHash = await bcrypt.hash(newPassword, SALT_ROUNDS);

        // Atomic single-use consumption (Finding AUTH-04, Ticket SEC-030) — same pattern as
        // authorization-code.service.ts (SEC-007) and mfa.service.ts's verifyBackupCode
        // (SEC-029): the conditional `where: { used: false }` makes the flip-to-used a single
        // atomic statement, closing the read-then-write race where two concurrent requests
        // presenting the same valid token could both pass the check above before either write
        // committed. `count === 0` means a concurrent request already consumed this token
        // between our initial read and this write — treated identically to "already used".
        // The password hash is only written once we're certain this request is the sole winner.
        const consumed = await prisma.passwordReset.updateMany({
            where: { tokenHash, used: false },
            data: { used: true },
        });

        if (consumed.count === 0) {
            throw new AppError(400, "invalid_token", "Reset token is invalid or expired");
        }

        await userRepository.update(reset.userId, { passwordHash: newHash });

        auditService.logPasswordResetCompleted(reset.userId, ip, userAgent);

        await this.revokeAllSecurityContext(reset.userId, "password_reset", ip, userAgent);
    },

    // Public profile
    sanitize(user: User) {
        const { passwordHash, mfaSecret, ...safe } = user;
        return safe;
    },
};