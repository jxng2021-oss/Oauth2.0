import type { Request, Response, NextFunction } from "express";
import { userServices } from "./user.service.js";
import { mfaService } from "./mfa.service.js";
import { userRepository } from "./user.repository.js";
import { AppError } from "../middleware/error.middleware.js";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { tokenService } from "../token/index.js";
import { auditService } from "../audit/audit.service.js";
import { webhookService } from "../webhooks/webhooks.service.js";
import { securityVerificationService } from "../security/security-verification.service.js";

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
                body.data.newPassword,
                req.ip,
                req.get("User-Agent")
            );

            await auditService.logPasswordChanged(req.user!.id, req.ip, req.get("User-Agent"));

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

            const token = await userServices.requestPasswordReset(body.data.email, req.ip, req.get("User-Agent"));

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

            await userServices.resetPassword(token, newPassword, req.ip, req.get("User-Agent"));
            res.json({ message: "Password reset successfully" });
        } catch (err) {
            next(err);
        }
    },

    // MFA

    async setupMfa(req: Request, res: Response, next: NextFunction) {
        try {
            await securityVerificationService.consumeVerification(req.user!.id, "mfa_enable");

            const { qrCode, secret } = await mfaService.setupMfa(req.user!.id);

            await auditService.logMfaEvent(req.user!.id, "MFA_SETUP", req.ip, req.get("User-Agent"));

            res.json({
                qrCode,
                secret,
                message: "Scan QR code with your authenticator app, then call /enable with the code",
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

            let backupCodes: string[];

            try {
                backupCodes = await mfaService.enableMfa(req.user!.id, totpCode);
            } catch (err) {
                await auditService.logMfaEvent(req.user!.id, "MFA_FAILED", req.ip, req.get("User-Agent"));
                throw err;
            }

            await auditService.logMfaEvent(req.user!.id, "MFA_ENABLED", req.ip, req.get("User-Agent"));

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

            try {
                await mfaService.disableMfa(req.user!.id, totpCode);
            } catch (err) {
                await auditService.logMfaEvent(req.user!.id, "MFA_FAILED", req.ip, req.get("User-Agent"));
                throw err;
            }

            await auditService.logMfaEvent(req.user!.id, "MFA_DISABLED", req.ip, req.get("User-Agent"));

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
                await auditService.logMfaEvent(req.user!.id, "MFA_FAILED", req.ip, req.get("User-Agent"));
                throw new AppError(401, "invalid_backup_code", "Invalid backup code");
            }

            await auditService.logMfaEvent(req.user!.id, "MFA_VERIFIED", req.ip, req.get("User-Agent"));

            res.json({ message: "Backup code verified" });
        } catch (err) {
            next(err);
        }
    },

    async completeOnboarding(req: Request, res: Response, next: NextFunction) {
        try {
            const updated = await userRepository.update(req.user!.id, { onboardingCompletedAt: new Date() });
            res.json(userServices.sanitize(updated));
        } catch (err) {
            next(err);
        }
    },

    async getConsents(req: Request, res: Response, next: NextFunction) {
        try {
            // Lean projection — this page only ever renders id/scopes/createdAt plus the
            // owning application's id/name/websiteUri, not the full UserConsent row or logoUri.
            const consents = await prisma.userConsent.findMany({
                where: { userId: req.user!.id, isActive: true },
                select: {
                    id: true,
                    scopes: true,
                    createdAt: true,
                    applicationId: true,
                    application: { select: { id: true, name: true, websiteUri: true } },
                },
            });

            res.json(
                consents.map((c) => ({
                    id: c.id,
                    scopes: c.scopes,
                    createdAt: c.createdAt,
                    clientId: c.applicationId,
                    client: c.application,
                }))
            );
        } catch (err) {
            next(err);
        }
    },

    async revokeConsent(req: Request, res: Response, next: NextFunction) {
        try {
            // Route param is still named :clientId for wire-compatibility with the accounts
            // app's existing DELETE /users/me/consents/:clientId call, but consent (and thus
            // this revoke) is Application-scoped — see prisma/schema.prisma's UserConsent.
            const applicationId = req.params.clientId as string;

            await prisma.userConsent.updateMany({
                where: {
                    userId: req.user!.id,
                    applicationId,
                },
                data: { isActive: false },
            });

            // Revoke tokens across every OAuth client belonging to this application.
            await tokenService.revokeAllUserTokensForApplication(req.user!.id, applicationId);

            await auditService.logConsentRevoked(req.user!.id, applicationId, req.ip, req.get("User-Agent"));
            webhookService.deliverEventForApplication("consent.revoked", applicationId, {
                applicationId,
                userId: req.user!.id,
            });

            res.json({ message: "Access revoked successfully" });
        } catch (err) {
            next(err);
        }
    },
};
