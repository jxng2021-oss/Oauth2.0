import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../middleware/error.middleware.js";
import { auditService } from "../audit/audit.service.js";
import { sessionService } from "../session/session.service.js";
import { tokenService } from "../token/index.js";
import { systemClientService } from "../clients/system-client.service.js";
import { userServices } from "../users/user.service.js";
import { passkeyService } from "./passkey.service.js";
import { passkeyRepository } from "./passkey.repository.js";
import { resolveAppType, appCookieNames, appCookiePath } from "../lib/app-type.js";
import { securityVerificationService } from "../security/security-verification.service.js";
import { authorizationCodeService } from "../oauth/services/authorization-code.service.js";
import { consentFlowService } from "../oauth/services/consent-flow.service.js";

const registerVerifySchema = z.object({
    response: z.record(z.string(), z.unknown()),
    name: z.string().min(1).max(60).optional(),
});

const loginVerifySchema = z.object({
    stateId: z.string().min(1),
    response: z.record(z.string(), z.unknown()),
    // Present when this passkey login is completing a hosted /oauth/authorize flow rather than
    // a plain accounts/console dashboard sign-in — see the sessionId branch below.
    sessionId: z.string().min(1).optional(),
});

export const passkeyController = {
    // ── Authenticated management ──

    async list(req: Request, res: Response, next: NextFunction) {
        try {
            const passkeys = await passkeyRepository.findByUserId(req.user!.id);
            res.json(
                passkeys.map((p) => ({
                    id: p.id,
                    name: p.name,
                    deviceType: p.deviceType,
                    backedUp: p.backedUp,
                    createdAt: p.createdAt,
                    lastUsedAt: p.lastUsedAt,
                }))
            );
        } catch (err) {
            next(err);
        }
    },

    async registerOptions(req: Request, res: Response, next: NextFunction) {
        try {
            await securityVerificationService.consumeVerification(req.user!.id, "passkey_register");

            const user = await prisma.user.findUnique({ where: { id: req.user!.id } });

            if (!user) {
                throw new AppError(404, "user_not_found", "User not found");
            }

            const options = await passkeyService.generateRegistrationOptionsFor(user.id, user.email);
            res.json(options);
        } catch (err) {
            next(err);
        }
    },

    async registerVerify(req: Request, res: Response, next: NextFunction) {
        try {
            const body = registerVerifySchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            let passkey;
            try {
                passkey = await passkeyService.verifyRegistration(
                    req.user!.id,
                    body.data.response as never,
                    body.data.name?.trim() || "Passkey"
                );
            } catch (err) {
                await auditService.logPasskeyFailed(req.user!.id, req.ip, req.get("User-Agent"));
                throw err;
            }

            await auditService.logPasskeyRegistered(req.user!.id, req.ip, req.get("User-Agent"));

            res.status(201).json({
                id: passkey.id,
                name: passkey.name,
                deviceType: passkey.deviceType,
                backedUp: passkey.backedUp,
                createdAt: passkey.createdAt,
            });
        } catch (err) {
            next(err);
        }
    },

    async remove(req: Request, res: Response, next: NextFunction) {
        try {
            const { id } = req.params;

            // Finding PASSKEY-03 / Ticket SEC-035 — same step-up email-OTP requirement as
            // registration (registerOptions above), so an attacker with a merely stolen (not
            // otherwise-compromised) session can't strip a victim's passkey-based
            // authentication without also proving access to their inbox.
            await securityVerificationService.consumeVerification(req.user!.id, "passkey_remove");

            const passkey = await passkeyRepository.findById(id as string);

            if (!passkey || passkey.userId !== req.user!.id) {
                throw new AppError(404, "not_found", "Passkey not found");
            }

            await passkeyRepository.delete(passkey.id);
            await auditService.logPasskeyRemoved(req.user!.id, req.ip, req.get("User-Agent"));

            res.json({ message: "Passkey removed" });
        } catch (err) {
            next(err);
        }
    },

    // ── Public login flow ──

    async loginOptions(req: Request, res: Response, next: NextFunction) {
        try {
            const { options, stateId } = await passkeyService.generateLoginOptions();
            res.json({ options, stateId });
        } catch (err) {
            next(err);
        }
    },

    async loginVerify(req: Request, res: Response, next: NextFunction) {
        try {
            const body = loginVerifySchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            let user;
            try {
                user = await passkeyService.verifyLogin(body.data.stateId, body.data.response as never);
            } catch (err) {
                await auditService.logPasskeyFailed(undefined, req.ip, req.get("User-Agent"));
                throw err;
            }

            // Completing a hosted /oauth/authorize login, not a dashboard sign-in — resume the
            // OAuth flow instead of issuing a dashboard session/cookies. Mirrors how
            // /users/login and /users/verify-mfa already branch on an optional sessionId.
            if (body.data.sessionId) {
                const oauthSession = await authorizationCodeService.getOAuthSession(body.data.sessionId);

                await auditService.logPasskeyVerified(user.id, req.ip, req.get("User-Agent"), {
                    applicationId: oauthSession.applicationId,
                    oauthClientId: oauthSession.clientId,
                    correlationId: body.data.sessionId,
                });

                const { redirect } = await consentFlowService.continueAuthorization({
                    sessionId: body.data.sessionId,
                    oauthSession,
                    userId: user.id,
                    ip: req.ip,
                    userAgent: req.get("User-Agent"),
                });

                res.json({ redirect });
                return;
            }

            // Passkey authentication is already a strong two-factor-equivalent (device
            // possession + biometric/PIN) — skip the separate password+TOTP MFA step entirely,
            // same as any other "already fully authenticated" login path.
            const systemClient = await systemClientService.getGlobalSystemClient();
            const sessionToken = await sessionService.createSession(user.id, req.get("user-agent"), req.ip);

            const tokens = await tokenService.IssueDirectLoginTokenSet({
                userId: user.id,
                oauthClientId: systemClient.id,
                publicClientId: systemClient.clientId,
                role: user.role,
                email: user.email,
            });

            const isProd = process.env.NODE_ENV === "production";
            const loginAppType = resolveAppType(req);
            const { accessTokenName, refreshTokenName } = appCookieNames(loginAppType);
            // Finding SESSION-02 (part 2) / Ticket SEC-046 — see the matching comment in
            // auth.controller.ts's login().
            const cookiePath = appCookiePath(loginAppType);

            res.cookie("session_token", sessionToken, {
                httpOnly: true,
                secure: isProd,
                sameSite: isProd ? "none" : "lax",
                // Finding SESSION-08, Ticket SEC-053 — matches session.service.ts's SESSION_TTL,
                // the actual server-side expiry backing this cookie's value.
                maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
            });

            res.cookie(accessTokenName, tokens.accessToken, {
                httpOnly: true,
                secure: isProd,
                sameSite: isProd ? "none" : "lax",
                path: cookiePath,
                maxAge: 15 * 60 * 1000,
            });

            res.cookie(refreshTokenName, tokens.refreshToken, {
                httpOnly: true,
                secure: isProd,
                sameSite: isProd ? "none" : "lax",
                path: cookiePath,
                maxAge: 7 * 24 * 60 * 60 * 1000,
            });

            await auditService.logLogin(user.id, req.ip, req.get("User-Agent"));

            res.json({ user: userServices.sanitize(user) });
        } catch (err) {
            next(err);
        }
    },
};
