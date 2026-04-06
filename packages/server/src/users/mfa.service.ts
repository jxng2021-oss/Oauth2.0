import speakeasy from "speakeasy";
import qrcode from "qrcode";
import crypto from "crypto";
import bcrypt from "bcrypt"
import { prisma } from "../lib/prisma";
import { userRepository } from "./user.repository";
import { AppError } from "../middleware/error.middleware";
import { env } from "../lib/env";

const BACKUP_CODE_COUNT = 10;
const BACKUP_CODE_SALT_ROUNDS = 10;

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
            length: 20
        });

        // Store secret temporarily, not enabled until verified
        await userRepository.update(userId, { mfaSecret: secret.base32.toLocaleUpperCase() });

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
            secret: user.mfaSecret?.toUpperCase(),
            encoding: "base32",
            token: totpCode,
            window: 1,
            algorithm: "sha1" // ← Explicitly add this - Google Authenticator uses SHA1
        });

        console.log("Verification result:", valid);

        if (!valid) {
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
            secret: user.mfaSecret!,
            encoding: "base32",
            token: totpCode,
            window: 1,
        });

        if (!valid) {
            throw new AppError(400, "invalid_totp", "Invalid TOTP code");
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

        return speakeasy.totp.verify({
            secret: user.mfaSecret?.toUpperCase(),
            encoding: "base32",
            token: totpCode,
            window: 1,
            algorithm: 'sha1'
        });
    },

    // Verify backup code
    async verifyBackupCode(userId: string, code: string): Promise<boolean> {

        const backupCodes = await prisma.mfaBackupCode.findMany({
            where: { userId, used: false },
        });

        for (const stored of backupCodes) {
            const match = await bcrypt.compare(code, stored.codeHash);

            if (match) {
                await prisma.mfaBackupCode.update({
                    where: { id: stored.id },
                    data: { used: true },
                });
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
    }
}