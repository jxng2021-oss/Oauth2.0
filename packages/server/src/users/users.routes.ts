import { Router } from "express";
import { authController } from "./auth.controller";
import { profileController } from "./profile.controller";
import { authenticate, requireAdmin } from "../middleware/auth.middleware";
import { rateLimitByIp, rateLimitByUser } from "../middleware/rate-limit.middleware";
import { userRepository } from "./user.repository";
import { userServices } from "./user.service";
import { AppError } from "../middleware/error.middleware";
import type { Request, Response, NextFunction } from "express"
import { prisma } from "../lib/prisma";
import { tokenService } from "../token";

export const userRoutes = Router();

// Public
userRoutes.post("/register", rateLimitByIp("auth"), authController.register);
userRoutes.post("/login", rateLimitByIp("auth"), authController.login);
userRoutes.post("/verify-mfa", rateLimitByIp("auth"), authController.verifyMfa);
userRoutes.post("/forgot-password", rateLimitByIp("sensitive"), profileController.forgotPassword);
userRoutes.post("/reset-password", rateLimitByIp("sensitive"), profileController.resetPassword);

// Authenticated
userRoutes.post("/logout", authenticate, authController.logout);
userRoutes.get("/me", authenticate, profileController.getMe);
userRoutes.put("/me", authenticate, rateLimitByUser("api"), profileController.updateMe);
userRoutes.post("/me/change-password", authenticate, rateLimitByUser("sensitive"), profileController.changePassword);

// MFA
userRoutes.get("/me/mfa/status", authenticate, profileController.getMfaStatus);
userRoutes.post("/me/mfa/setup", authenticate, profileController.setupMfa);
userRoutes.post("/me/mfa/enable", authenticate, profileController.enableMfa);
userRoutes.post("/me/mfa/disable", authenticate, rateLimitByUser("sensitive"), profileController.disableMfa);
userRoutes.post("/me/mfa/verify-backup", authenticate, profileController.verifyBackupCode);

// Admin
userRoutes.get("/", authenticate, requireAdmin, async (req: Request, res: Response, next: NextFunction) => {

    try {

        const query = (req.query.q as string) ?? "";
        const users = await userRepository.searchUsers(query);
        res.json(users.map(userServices.sanitize));
    } catch (err) {
        next(err);
    }
});

userRoutes.get("/:id", authenticate, requireAdmin, async (req: Request, res: Response, next: NextFunction) => {

    try {

        const id = req.params.id as string; 

        const user = await userRepository.findById(id);
        if (!user) throw new AppError(404, "user_not_found", "User not found");
        res.json(userServices.sanitize(user));
    } catch (err) {
        next(err);
    }
});

// Get consents for current user (used by dashboard home)
userRoutes.get("/me/consents", authenticate, async (req: Request, res: Response, next: NextFunction) => {

    try {

        const consents = await prisma.userConsent.findMany({
            where: { userId: req.user!.id, isActive: true },
            include: { client: { select: { id: true, name: true, logoUri: true } } }, 
        });
        
        res.json(consents);
    } catch (err) {
        next(err);
    }
});

// Revoke a specific consent (used by third-party apps page)
userRoutes.delete("/me/consents/:clientId", authenticate, async (req: Request, res: Response, next: NextFunction) => {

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
}) 