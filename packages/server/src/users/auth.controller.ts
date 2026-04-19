import type { Request, Response, NextFunction } from "express";
import { userServices } from "./user.service";
import { mfaService } from "./mfa.service";
import { tokenService } from "../token";
import { prisma } from "../lib/prisma";
import { AppError } from "../middleware/error.middleware";
import { z } from "zod"
import { auditService } from "../audit/audit.service";
import { sessionService } from "../session/session.service";

const registerSchema = z.object({
    email: z.email(),
    username: z.string().min(3).max(30),
    password: z.string().min(8),
    givenName: z.string().optional(),
    familyName: z.string().optional(),
});

const loginSchema = z.object({
    email: z.email(),
    password: z.string().min(1),
});

const mfaSchema = z.object({
    totpCode: z.string().length(6),
});

export const authController = {

    async register(req: Request, res: Response, next: NextFunction) {

        try {

            const body = registerSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const user = await userServices.register(body.data);

            return res.status(201).json({
                message: "Registration successful",
                user: userServices.sanitize(user),
            });
        } catch (err) {
            next(err);
        }
    },

    async login(req: Request, res: Response, next: NextFunction) {

        try {

            const body = loginSchema.safeParse(req.body)

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const user = await userServices.validateCredentials(
                body.data.email,
                body.data.password,
                req.ip,
                req.get("User-Agent")
            );

            // If MFA enabled, return partial auth, frontend redirects to MFA page
            if (user.mfaEnabled) {

                // Store pending auth in Redis, 5 mins window
                const { redis } = await import("../lib/redis");
                const pendingKey = `mfa:pending:${user.id}`;
                await redis.setex(pendingKey, 300, JSON.stringify({ userId: user.id }));

                res.json({
                    mfaRequired: true,
                    userId: user.id,
                });

                return;
            }

            // No MFA, issue tokens directly 
            // For dashboard login use a system client
            const systemClient = await prisma.client.findFirst({
                where: { name: "system", ownerId: user.id },
            });

            if (!systemClient) {
                throw new AppError(500, "system_error", "No system client found");
            }

            const userAgent = req.get("user-agent");
            const ipAddress = req.ip;

            const sessionToken = await sessionService.createSession(user.id, userAgent, ipAddress);

            const tokens = await tokenService.IssueDirectLoginTokenSet({
                userId: user.id,
                clientId: systemClient.id,
                clientUuid: systemClient.id,
                role: user.role,
                email: user.email,
            });

            res.cookie("session_token", sessionToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
                maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
            })

            const origin = req.headers.origin || '';
            const appType = req.headers['x-app-type'] as string || (origin.includes(':3001') ? 'console' : 'accounts');

            const accessTokenName = appType === 'console' ? 'console_access_token' : 'accounts_access_token';
            const refreshTokenName = appType === 'console' ? 'console_refresh_token' : 'accounts_refresh_token';

            res.cookie(accessTokenName, tokens.accessToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
                maxAge: 15 * 60 * 1000, // 15 mins
            });

            res.cookie(refreshTokenName, tokens.refreshToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
                maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
            })

            await auditService.logLogin(user.id, req.ip, req.get("User-Agent"));

            res.json({ user: userServices.sanitize(user) });
        } catch (err) {
            next(err);
        }
    },

    async verifyMfa(req: Request, res: Response, next: NextFunction) {

        try {

            const { userId, totpCode } = req.body as {
                userId: string;
                totpCode: string;
            };

            if (!userId || !totpCode) {
                throw new AppError(400, "validation_error", "userId and totpCode required");
            }

            // Check pending MFA state in Redis
            const { redis } = await import("../lib/redis");
            const pendingKey = `mfa:pending:${userId}`;
            const pending = await redis.get(pendingKey);

            if (!pending) {
                throw new AppError(401, "invalid_state", "MFA session expired or invalid");
            }

            const valid = await mfaService.verifyTotp(userId, totpCode);

            if (!valid) {
                throw new AppError(401, "invalid_totp", "Invalid TOTP code");
            }

            await redis.del(pendingKey);

            const user = await prisma.user.findUnique({ where: { id: userId } });

            if (!user) {
                throw new AppError(404, "user_not_found", "User not found");
            }

            const systemClient = await prisma.client.findFirst({
                where: { name: "system", ownerId: user.id },
            });

            if (!systemClient) {
                throw new AppError(500, "system_error", "No system client found");
            }

            const userAgent = req.get("user-agent");
            const ipAddress = req.ip;
            const sessionToken = await sessionService.createSession(user.id, userAgent, ipAddress);

            const tokens = await tokenService.IssueDirectLoginTokenSet({
                userId: user.id,
                clientId: systemClient.id,
                clientUuid: systemClient.id,
                role: user.role,
                email: user.email,
            });

            res.cookie("session_token", sessionToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
                maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
            });

            const origin = req.headers.origin || '';
            const appType = req.headers['x-app-type'] as string || (origin.includes(':3001') ? 'console' : 'accounts');

            const accessTokenName = appType === 'console' ? 'console_access_token' : 'accounts_access_token';
            const refreshTokenName = appType === 'console' ? 'console_refresh_token' : 'accounts_refresh_token';

            res.cookie(accessTokenName, tokens.accessToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
                maxAge: 15 * 60 * 1000, // 15 mins
            });

            res.cookie(refreshTokenName, tokens.refreshToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
                maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
            })

            res.json({ user: userServices.sanitize(user), ...tokens });
        } catch (err) {
            next(err)
        }
    },

    async logout(req: Request, res: Response, next: NextFunction) {

        try {

            const origin = req.headers.origin || '';
            const appType = req.headers['x-app-type'] as string || 
                            (origin.includes(':3001') ? 'console' : 'accounts');

            const refreshTokenName = appType === 'console' ? 'console_refresh_token' : 'accounts_refresh_token';
            const accessTokenName = appType === 'console' ? 'console_access_token' : 'accounts_access_token';

            const refresh_token = req.cookies[refreshTokenName];

            if (refresh_token) {              
                await tokenService.revokeToken(refresh_token, "REFRESH");  
            }

            const isProd = process.env.NODE_ENV === 'production';
        
            const clearOptions = {
                httpOnly: true,
                secure: isProd,
                sameSite: (isProd ? 'none' : 'lax') as 'none' | 'lax',
                path: '/', 
            };

            res.clearCookie(accessTokenName, clearOptions);
            res.clearCookie(refreshTokenName, clearOptions);

            res.json({ message: "Logged out successfully"});
        } catch (err) {
            next(err);
        }
    },
}