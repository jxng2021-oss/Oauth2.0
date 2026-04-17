import type { Request, Response, NextFunction } from "express";
import { userServices } from "./user.service";
import { mfaService } from "./mfa.service";
import { userRepository } from "./user.repository";
import { AppError } from "../middleware/error.middleware";
import { z } from "zod"
import { prisma } from "../lib/prisma";
import { tokenService } from "../token";

const updateProfileSchema = z.object({
    givenName: z.string().optional(),
    familyName: z.string().optional(),
    picture: z.string().url().optional(),
});

const changePasswordSchema = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8),
});

const resetPasswordSchema = z.object({
    email: z.email(),
});

export const profileController = {

    async getMe(req: Request, res: Response, next: NextFunction) {

        try {

            const user = await userRepository.findById(req.user!.id);

            if (!user) {
                throw new AppError(404, "user_not_found", "User not found");
            }
            
            res.json(userServices.sanitize(user));
        } catch (err) {
            next(err);
        }
    },

    async updateMe(req: Request, res: Response, next: NextFunction) {

        try {

            const body = updateProfileSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const updated = await userServices.updateProfile(req.user!.id, body.data);
            res.json(userServices.sanitize(updated));
        } catch (err) {
            next(err);
        }
    },

    async changePassword(req: Request, res: Response, next: NextFunction) {

        try {

            const body = changePasswordSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            await userServices.changePassword(
                req.user!.id,
                body.data.currentPassword,
                body.data.newPassword
            );

            res.json({ message: "Password changed successfully" });
        } catch (err) {
            next(err);
        }
    },

    async forgotPassword(req: Request, res: Response, next: NextFunction) {

        try {

            const body = resetPasswordSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const token = await userServices.requestPasswordReset(body.data.email);

            // In production this would be email, returning for dev convenience
            res.json({
                message: "If an account is associated with this email, you will receive instructions shortly.",
                ...(process.env.NODE_ENV === "development" && { devToken: token }),
            });
        } catch (err) {
            next(err);
        }
    },

    async resetPassword(req: Request, res: Response, next: NextFunction) {

        try {

            const { token, newPassword } = req.body as {
                token: string;
                newPassword: string;
            };

            if (!token || !newPassword) {
                throw new AppError(400, "validation_error", "token and newPassword required");
            }

            await userServices.resetPassword(token, newPassword);
            res.json({ message: "Password reset successfully" });
        } catch (err) {
            next(err);
        }
    },

    // MFA

    async setupMfa(req: Request, res: Response, next: NextFunction) {

        try {

            const { qrCode, secret } = await mfaService.setupMfa(req.user!.id);
        
            res.json({
                qrCode,
                secret,
                message: "Scan QR code with your authenticator app, then call /enable with the code"
            });
        } catch (err) {
            next(err);
        }
    },

    async enableMfa(req: Request, res: Response, next: NextFunction) {
        try {
            const { totpCode } = req.body as { totpCode: string };
            if (!totpCode) {
                throw new AppError(400, "validation_error", "totpCode required");
            }

            const backupCodes = await mfaService.enableMfa(req.user!.id, totpCode);
            res.json({
                message: "MFA enabled successfully",
                backupCodes,
            });
        } catch (err) {
            next(err);
        }
    },

    async disableMfa(req: Request, res: Response, next: NextFunction) {

        try {

            const { totpCode } = req.body as { totpCode: string };

            if (!totpCode) {
                throw new AppError(400, "validation_error", "totpCode required");
            }

            await mfaService.disableMfa(req.user!.id, totpCode);
            res.json({ message: "MFA disabled successfully" });
        } catch (err) {
            next(err);
        }
    },

    async getMfaStatus(req: Request, res: Response, next: NextFunction) {

        try {

            const user = await userRepository.findById(req.user!.id);
            if (!user) throw new AppError(404, "user_not_found", "User not found");

            res.json({
                mfaEnabled: user.mfaEnabled,
            });
        } catch (err) {
            next(err);
        }
    },

    async verifyBackupCode(req: Request, res: Response, next: NextFunction) {

        try {

            const { code } = req.body as { code: string };
            if (!code) {
                throw new AppError(400, "validation_error", "code required");
            }

            const valid = await mfaService.verifyBackupCode(req.user!.id, code);
            if (!valid) {
                throw new AppError(401, "invalid_backup_code", "Invalid backup code");
            }

            res.json({ message: "Backup code verified" });
        } catch (err) {
            next(err);
        }
    },

    async getConsents(req: Request, res: Response, next: NextFunction) {
    
        try {
    
            const consents = await prisma.userConsent.findMany({
                where: { userId: req.user!.id, isActive: true },
                include: { client: { select: { id: true, name: true, logoUri: true } } }, 
            });
            
            res.json(consents);
        } catch (err) {
            next(err);
        }
    },

    async revokeConsent(req: Request, res: Response, next: NextFunction) {
    
        try {
    
            const clientId = req.params.clientId as string
    
            await prisma.userConsent.updateMany({
                where: {
                    userId: req.user!.id,
                    clientId: clientId as string,
                },
                data: { isActive: false },
            });
    
            // Also revoke all tokens for this client + user combination
            await tokenService.revokeAllUserTokensForClient(req.user!.id, clientId);
    
            res.json({ message: "Access revoked successfully" });
        } catch (err) {
            next(err);
        }
    },
}