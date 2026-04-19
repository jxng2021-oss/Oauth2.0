import { Request, Response, NextFunction } from "express";
import { AppError } from "../middleware/error.middleware";
import crypto from "crypto"
import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";
import { keyService } from "../keys/key.service";
import { auditService } from "../audit/audit.service";
import { tokenService } from "../token";
import { env } from "../lib/env";
import jwt from "jsonwebtoken"

export const refreshTokenController = async (req: Request, res: Response, next: NextFunction) => {

    try {

        const origin = req.headers.origin || '';
        const appType = req.headers['x-app-type'] as string || 
                        (origin.includes(':3001') ? 'console' : 'accounts');

        const refreshTokenName = appType === 'console' ? 'console_refresh_token' : 'accounts_refresh_token';
        const accessTokenName = appType === 'console' ? 'console_access_token' : 'accounts_access_token';

        const refresh_token = req.cookies[refreshTokenName];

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
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
                maxAge: 15 * 60 * 1000,
            });

            res.cookie(refreshTokenName, newRawRefreshToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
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
}
