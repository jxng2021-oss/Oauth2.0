import bcrypt from "bcrypt"
import { userRepository } from "./user.repository"
import { AppError } from "../middleware/error.middleware"
import { prisma } from "../lib/prisma"
import type { User } from "@prisma/client"
import { auditService } from "../audit/audit.service"
import { emailService } from "../email/email.service"
import { passwordValidator } from "../password/password.service"

const SALT_ROUNDS = 12;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MINUTES = 30;

export const userServices = {

    // Registration
    async register(data: {
        email: string;
        username: string;
        password: string;
        givenName?: string;
        familyName?: string;
    }): Promise<User> {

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

        const user = await userRepository.create({
            email: data.email,
            username: data.username,
            passwordHash,
            givenName: data.givenName,
            familyName: data.familyName,
        });

        // Auto-create system client for dashboard login
        await prisma.client.create({
            data: {
                name: "system",
                description: "Internal system client for dashboard login",
                clientType: "CONFIDENTIAL",
                allowedScopes: "openid profile email",
                ownerId: user.id,
                isActive: true,
            },
        });

        return user;
    },

    // Login 
    async validateCredentials(
        email: string,
        password: string,
        ip?: string,
        userAgent?: string
    ): Promise<User> {
        console.log(email);
        console.log(password)
        const user = await userRepository.findByEmail(email);

        if (!user) {            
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

            const updated = await userRepository.incrementFailedLogins(user.id);

            if (updated.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {

                const lockedUntil = new Date(
                    Date.now() + LOCK_DURATION_MINUTES * 60 * 1000
                );
                
                await userRepository.lockAccount(user.id, lockedUntil);

                auditService.logAccountLocked(user.id, ip);
                throw new AppError(423, "account_locked", `Too many failed attempts. Account locked for ${LOCK_DURATION_MINUTES} minutes`);
            }

            auditService.logLoginFailed(user?.id, ip, userAgent, "invalid_password");
            throw new AppError(401, "invalid_credentials", "Invalid email or password");
        }

        // Reset failed attempts on successful login
        await userRepository.resetFailedLogin(user.id);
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
        newPassword: string
    ): Promise<void> {

        const user = await userRepository.findById(userId);

        if (!user) {
            throw new AppError(404, "user_not_found", "User not found");
        }

        const match = await bcrypt.compare(currentPassword, user.passwordHash);

        if (!match) {
            throw new AppError(401, "invalid_credentials", "Current password is incorrect   ")
        }

        const newHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
        await userRepository.update(userId, { passwordHash: newHash });
    },

    // Password reset
    async requestPasswordReset(email: string): Promise<string> {

        const user = await userRepository.findByEmail(email);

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
        
        // 2. Calculate expiration (e.g., 24 hours from now)
        const expires = new Date(Date.now() + 24 * 60 * 60 * 1000);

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

    async resetPassword(token: string, newPassword: string): Promise<void> {

        const crypto = await import("crypto");;
        const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

        const reset = await prisma.passwordReset.findUnique({
            where: { tokenHash },
        });

        if (!reset || reset.used || reset.expiresAt < new Date()) {
            throw new AppError(400, "invalid_token", "Reset token is invalid or expired");
        }

        const newHash = await bcrypt.hash(newPassword, SALT_ROUNDS);

        await Promise.all([
            userRepository.update(reset.userId, { passwordHash: newHash }),
            prisma.passwordReset.update({
                where: { tokenHash },
                data: { used: true },
            }),
        ]);
    },

    // Public profile
    sanitize(user: User) {
        const { passwordHash, mfaSecret, ...safe } = user;
        return safe;
    },
};