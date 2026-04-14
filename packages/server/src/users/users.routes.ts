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
import crypto from "crypto"
import { auditService } from "../audit/audit.service";
import { keyService } from "../keys/key.service";
import { env } from "../lib/env"
import { redis } from "../lib/redis";
import jwt from "jsonwebtoken"
import { verficationController } from "../email/verification.controller";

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
userRoutes.post("/me/send-verification", authenticate, verficationController.sendVerification);
userRoutes.get("/verify-email", verficationController.verifyEmail);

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
});

// Slient token refresh for frontend apps (Accounts & Console)
// Token refresh for frontend apps (Accounts & Console)
userRoutes.post("/refresh-token", async (req: Request, res: Response, next: NextFunction) => {

    try {

        const origin = req.headers.origin || '';
        const appType = req.headers['x-app-type'] as string || 
                        (origin.includes(':3001') ? 'console' : 'accounts');

        const refreshTokenName = appType === 'console' ? 'console_refresh_token' : 'accounts_refresh_token';
        const accessTokenName = appType === 'console' ? 'console_access_token' : 'accounts_access_token';
        console.log(refreshTokenName);
        const refresh_token = req.cookies[refreshTokenName];
        console.log("refresh token:", refresh_token);


        if (!refresh_token) {
            throw new AppError(400, "invalid_request", "refresh_token required");
        }

        const tokenHash = crypto.createHash("sha256").update(refresh_token).digest("hex");
        
        // Use transaction for atomicity
        const result = await prisma.$transaction(async (tx) => {
            // 1. Find and lock the token row
            const storedToken = await tx.refreshToken.findUnique({
                where: { tokenHash },
                include: { 
                    user: true,
                    client: true 
                }
            });

            const isRevoked = await tx.tokenBlacklist.findUnique({
                where: { tokenHash }
            });


            if (isRevoked) {
                throw new AppError(403, "invalid_grant", "Refresh token has been revoked");
            }

            if (!storedToken) {
                throw new AppError(403, "invalid_grant", "Invalid refresh token");
            }

            // 2. Verify this is a system client token (your own apps)
            if (storedToken.client.name !== "system") {
                throw new AppError(403, "invalid_grant", "This endpoint is only for internal apps");
            }

            // 3. Check for token reuse (already revoked)
            if (storedToken.revokedAt) {
                // Token reuse detected - revoke entire family
                await tx.refreshToken.updateMany({
                    where: { family: storedToken.family, revokedAt: null },
                    data: { revokedAt: new Date() },
                });
                
                await tx.accessToken.updateMany({
                    where: { userId: storedToken.userId },
                    data: { revokedAt: new Date() },
                });
                
                // Add to blacklist
                const pipeline = redis.pipeline();
                const familyTokens = await tx.refreshToken.findMany({
                    where: { family: storedToken.family }
                });
                
                for (const t of familyTokens) {
                    pipeline.setex(`${t.tokenHash}`, 60 * 60 * 24, "1");
                }
                await pipeline.exec();
                
                await auditService.logTokenReuseDetected(storedToken.userId, req.ip);
                
                throw new AppError(401, "invalid_grant", "Token reuse detected - all sessions revoked");
            }

            // 4. Check expiry
            if (storedToken.expiresAt < new Date()) {
                throw new AppError(401, "invalid_grant", "Refresh token expired");
            }

            // 5. Revoke the old token
            await tx.refreshToken.update({
                where: { tokenHash },
                data: { revokedAt: new Date() },
            });

            // 6. Add old token to blacklist
            await redis.setex(`blacklist:${tokenHash}`, 60 * 60 * 24, "1");

            // 7. Generate new tokens using your existing service
            // Note: We need to call tokenService methods, but they use their own Prisma instance
            // So we do the token generation here within the transaction
            
            const activeKey = await keyService.getActiveKey();

            let privateKey: crypto.KeyObject | string = activeKey.decryptedPrivateKey;
            
                try {
            
                     // Try to create a KeyObject (jsonwebtoken accepts this)
                    privateKey = crypto.createPrivateKey(activeKey.decryptedPrivateKey);
                    console.log('✅ Converted to KeyObject successfully');
                } catch (err) {
                    console.log('Failed to convert to KeyObject, using PEM string');
                }
            
            const expiresIn = tokenService.parseExpiry(env.JWT_ACCESS_TOKEN_EXPIRY);

            // New access token
            const accessPayload = {
                sub: storedToken.userId,
                clientId: storedToken.clientId,
                scope: "openid profile email",
                role: storedToken.user.role,
            };

            const newAccessToken = jwt.sign(accessPayload, privateKey, {
                algorithm: "RS256",
                expiresIn: env.JWT_ACCESS_TOKEN_EXPIRY as jwt.SignOptions["expiresIn"],
                keyid: activeKey.kid,
            });

            // New refresh token
            const newRawRefreshToken = crypto.randomBytes(64).toString("hex");
            const newRefreshTokenHash = tokenService.hash(newRawRefreshToken);
            const newRefreshExpiresAt = new Date(Date.now() + tokenService.parseExpiry(env.JWT_REFRESH_TOKEN_EXPIRY) * 1000);

            // Store new refresh token (same family for rotation tracking)
            await tx.refreshToken.create({
                data: {
                    tokenHash: newRefreshTokenHash,
                    clientId: storedToken.clientId,
                    userId: storedToken.userId,
                    family: storedToken.family, // Keep the same family!
                    expiresAt: newRefreshExpiresAt,
                },
            });

            // Store new access token hash
            const newAccessTokenHash = tokenService.hash(newAccessToken);
            await tx.accessToken.create({
                data: {
                    tokenHash: newAccessTokenHash,
                    clientId: storedToken.clientId,
                    userId: storedToken.userId,
                    scope: "openid profile email",
                    expiresAt: new Date(Date.now() + expiresIn * 1000),
                },
            });

            res.cookie(accessTokenName, newAccessToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'lax',
                maxAge: 15 * 60 * 1000,
            });

            res.cookie(refreshTokenName, newRawRefreshToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'lax',
                maxAge: 7 * 24 * 60 * 60 * 1000,
            });

            return {
                accessToken: newAccessToken,
                refreshToken: newRawRefreshToken,
                expiresIn,
                userId: storedToken.userId,
                clientId: storedToken.clientId,
            };
        });

        // Log successful refresh (outside transaction)
        await auditService.logTokenRefreshed(result.userId, result.clientId, req.ip, req.get("User-Agent"));

        

        res.json({ success: true, expires_in: result.expiresIn });

    } catch (err) {
        next(err);
    }
});