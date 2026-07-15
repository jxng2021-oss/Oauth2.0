import type { Request, Response, NextFunction } from "express";
import { userServices } from "./user.service.js";
import { mfaService } from "./mfa.service.js";
import { tokenService } from "../token/index.js";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../middleware/error.middleware.js";
import { z } from "zod"
import { auditService } from "../audit/audit.service.js";
import { sessionService } from "../session/session.service.js";
import { googleAuthService, type ConsoleApp } from "./google-auth.service.js";
import { githubAuthService } from "./github-auth.service.js";
import { systemClientService } from "../clients/system-client.service.js";
import { passkeyRepository } from "../passkeys/passkey.repository.js";
import { authorizationCodeService } from "../oauth/services/authorization-code.service.js";
import { markSecurityFeatureSatisfied } from "../oauth/services/consent-flow.service.js";
import { clientRepository } from "../clients/client.repository.js";
import { resolveAppType, appCookieNames } from "../lib/app-type.js";
import { env } from "../lib/env.js";
import type { User } from "../generated/prisma/client.js";

const socialAppUrl = (app: ConsoleApp) => (app === "console" ? env.CONSOLE_URL : env.ACCOUNTS_URL);
const socialDashboardPath = (app: ConsoleApp) => (app === "console" ? "/overview" : "/dashboard");

/**
 * Shared by every social-login callback (Google, GitHub, ...): once we've resolved a real
 * `User` row, this issues the same cookies a password login would and redirects the browser
 * straight into the dashboard.
 */
async function establishSocialLoginSession(req: Request, res: Response, user: User, app: ConsoleApp): Promise<void> {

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
    const accessTokenName = app === "console" ? "console_access_token" : "accounts_access_token";
    const refreshTokenName = app === "console" ? "console_refresh_token" : "accounts_refresh_token";

    res.cookie("session_token", sessionToken, {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? "none" : "lax",
        maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
    });

    res.cookie(accessTokenName, tokens.accessToken, {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? "none" : "lax",
        maxAge: 15 * 60 * 1000, // 15 mins
    });

    res.cookie(refreshTokenName, tokens.refreshToken, {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? "none" : "lax",
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });

    await auditService.logLogin(user.id, req.ip, req.get("User-Agent"));

    res.redirect(`${socialAppUrl(app)}${socialDashboardPath(app)}`);
}

const registerSchema = z.object({
    email: z.email(),
    username: z.string().min(3).max(30),
    password: z.string().min(8),
    givenName: z.string().optional(),
    familyName: z.string().optional(),
});

const verifySignupSchema = z.object({
    email: z.email(),
    code: z.string().length(6),
});

const resendSignupCodeSchema = z.object({
    email: z.email(),
});

const loginSchema = z.object({
    email: z.email(),
    password: z.string().min(1),
    // Present when this login is the hosted /oauth/authorize login page for a third-party
    // application, not AuthCore's own dashboard — lets the MFA check consult that
    // application's own MFA setting. See the comment in login() below.
    sessionId: z.string().optional(),
});

const mfaSchema = z.object({
    totpCode: z.string().length(6),
});

export const authController = {

    // Step 1 of signup — validates the form and emails a 6-digit code. No account exists yet.
    async startSignup(req: Request, res: Response, next: NextFunction) {

        try {

            const body = registerSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            await userServices.startSignup(body.data);

            return res.status(200).json({
                message: "Verification code sent",
                email: body.data.email,
            });
        } catch (err) {
            next(err);
        }
    },

    // Step 2 of signup — confirming the code is what actually creates the account.
    async verifySignup(req: Request, res: Response, next: NextFunction) {

        try {

            const body = verifySignupSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const user = await userServices.verifySignupCode(body.data.email, body.data.code);

            return res.status(201).json({
                message: "Registration successful",
                user: userServices.sanitize(user),
            });
        } catch (err) {
            next(err);
        }
    },

    async resendSignupCode(req: Request, res: Response, next: NextFunction) {

        try {

            const body = resendSignupCodeSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            await userServices.resendSignupCode(body.data.email);

            return res.status(200).json({ message: "Verification code resent" });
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

            // This is the one shared credential-check endpoint for both AuthCore's own
            // dashboard login (no sessionId — always enforces the user's personal MFA) and the
            // hosted /oauth/authorize login page for a third-party application (sessionId
            // present). In the latter case, an application that hasn't turned its own MFA
            // setting on at all shouldn't front-load a personal-MFA prompt the app never asked
            // for — skip it here, and let consent-flow.service.ts::continueAuthorization (called
            // next, via /oauth/callback) be the sole decision-maker for that application's login.
            // If the application HAS turned MFA on, personal MFA is still checked here first (so
            // existing behavior/UX is unchanged) — verifyMfa() below marks it "satisfied this
            // session" so continueAuthorization doesn't immediately ask the user to verify again.
            let enforceMfa = user.mfaEnabled;

            if (enforceMfa && body.data.sessionId) {
                try {
                    const session = await authorizationCodeService.getOAuthSession(body.data.sessionId);
                    const client = await clientRepository.findByClientId(session.clientId);
                    if (!client || !client.application.mfaEnabled) {
                        enforceMfa = false;
                    }
                } catch {
                    // Invalid/expired session — let the subsequent /oauth/callback call surface
                    // that error instead of failing the login itself here.
                }
            }

            // If MFA enabled, return partial auth, frontend redirects to MFA page
            if (enforceMfa) {

                // Store pending auth in Redis, 5 mins window
                const { redis } = await import("../lib/redis.js");
                const pendingKey = `mfa:pending:${user.id}`;
                await redis.setex(pendingKey, 300, JSON.stringify({ userId: user.id }));

                // A registered passkey overrides the TOTP step entirely — the frontend prompts
                // for the passkey instead of a 6-digit code when one exists.
                const hasPasskey = (await passkeyRepository.countByUserId(user.id)) > 0;

                res.json({
                    mfaRequired: true,
                    userId: user.id,
                    hasPasskey,
                });

                return;
            }

            // No MFA, issue tokens directly
            // For dashboard login use the single global AuthCore system client
            const systemClient = await systemClientService.getGlobalSystemClient();

            const userAgent = req.get("user-agent");
            const ipAddress = req.ip;

            const sessionToken = await sessionService.createSession(user.id, userAgent, ipAddress);

            const tokens = await tokenService.IssueDirectLoginTokenSet({
                userId: user.id,
                oauthClientId: systemClient.id,
                publicClientId: systemClient.clientId,
                role: user.role,
                email: user.email,
            });

            res.cookie("session_token", sessionToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
                maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
            })

            const { accessTokenName, refreshTokenName } = appCookieNames(resolveAppType(req));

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

            const { userId, totpCode, sessionId } = req.body as {
                userId: string;
                totpCode: string;
                // Present when this verification is completing a hosted /oauth/authorize login
                // rather than a plain dashboard sign-in — see the sessionId branch below.
                sessionId?: string;
            };

            if (!userId || !totpCode) {
                throw new AppError(400, "validation_error", "userId and totpCode required");
            }

            // Check pending MFA state in Redis
            const { redis } = await import("../lib/redis.js");
            const pendingKey = `mfa:pending:${userId}`;
            const pending = await redis.get(pendingKey);

            if (!pending) {
                throw new AppError(401, "invalid_state", "MFA session expired or invalid");
            }

            const valid = await mfaService.verifyTotp(userId, totpCode);

            if (!valid) {
                await auditService.logMfaEvent(userId, "MFA_FAILED", req.ip, req.get("User-Agent"));
                throw new AppError(401, "invalid_totp", "Invalid TOTP code");
            }

            await auditService.logMfaEvent(userId, "MFA_VERIFIED", req.ip, req.get("User-Agent"));
            await redis.del(pendingKey);

            // They just proved TOTP possession for their personal AuthCore account — if this is
            // completing an OAuth-flow login for an application that ALSO requires MFA, don't
            // immediately demand a second verification when /oauth/callback re-evaluates policy
            // right after this.
            if (sessionId) {
                await markSecurityFeatureSatisfied(sessionId, "mfa");
            }

            const user = await prisma.user.findUnique({ where: { id: userId } });

            if (!user) {
                throw new AppError(404, "user_not_found", "User not found");
            }

            const systemClient = await systemClientService.getGlobalSystemClient();

            const userAgent = req.get("user-agent");
            const ipAddress = req.ip;
            const sessionToken = await sessionService.createSession(user.id, userAgent, ipAddress);

            const tokens = await tokenService.IssueDirectLoginTokenSet({
                userId: user.id,
                oauthClientId: systemClient.id,
                publicClientId: systemClient.clientId,
                role: user.role,
                email: user.email,
            });

            res.cookie("session_token", sessionToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
                maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
            });

            const { accessTokenName, refreshTokenName } = appCookieNames(resolveAppType(req));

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

            const { accessTokenName, refreshTokenName } = appCookieNames(resolveAppType(req));

            const refresh_token = req.cookies[refreshTokenName];

            if (refresh_token) {
                const revoked = await tokenService.revokeToken(refresh_token, "REFRESH");
                if (revoked) {
                    await auditService.logTokenRevoked(revoked.userId, revoked.oauthClientId, req.ip, req.get("User-Agent"));
                }
            }

            const session_token = req.cookies?.session_token;

            if (session_token) {
                await sessionService.revokeSessionByToken(session_token);
                await auditService.logSessionRevoked(req.user!.id, "logout", req.ip, req.get("User-Agent"));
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
            res.clearCookie("session_token", clearOptions);

            res.json({ message: "Logged out successfully"});
        } catch (err) {
            next(err);
        }
    },

    // Redirects the browser to Google's consent screen. `app` tells the callback which
    // frontend to send the user back to afterwards.
    async googleLogin(req: Request, res: Response, next: NextFunction) {

        try {

            const app: ConsoleApp = req.query.app === "console" ? "console" : "accounts";
            const url = await googleAuthService.getAuthUrl(app);

            res.redirect(url);
        } catch (err) {
            next(err);
        }
    },

    // Google redirects the browser back here after the user approves the consent screen.
    // This is a full-page navigation, not an XHR call — on success we set cookies and
    // redirect straight into the dashboard, same as a normal password login would.
    async googleCallback(req: Request, res: Response, next: NextFunction) {

        let app: ConsoleApp = "accounts";

        try {

            const { code, state, error } = req.query as { code?: string; state?: string; error?: string };

            if (state) app = await googleAuthService.consumeState(state);

            if (error || !code) {
                res.redirect(`${socialAppUrl(app)}/auth/login?error=google_auth_cancelled`);
                return;
            }

            const profile = await googleAuthService.exchangeCode(code);
            const user = await googleAuthService.findOrCreateUser(profile);

            if (!user.isActive) {
                res.redirect(`${socialAppUrl(app)}/auth/login?error=account_deactivated`);
                return;
            }

            await establishSocialLoginSession(req, res, user, app);
        } catch (err) {
            if (err instanceof AppError) {
                console.error("Google login failed:", err.code, err.message);
                res.redirect(`${socialAppUrl(app)}/auth/login?error=google_auth_failed`);
                return;
            }
            next(err);
        }
    },

    // Redirects the browser to GitHub's consent screen. `app` tells the callback which
    // frontend to send the user back to afterwards.
    async githubLogin(req: Request, res: Response, next: NextFunction) {

        try {

            const app: ConsoleApp = req.query.app === "console" ? "console" : "accounts";
            const url = await githubAuthService.getAuthUrl(app);

            res.redirect(url);
        } catch (err) {
            next(err);
        }
    },

    // GitHub redirects the browser back here after the user approves the consent screen.
    async githubCallback(req: Request, res: Response, next: NextFunction) {

        let app: ConsoleApp = "accounts";

        try {

            const { code, state, error } = req.query as { code?: string; state?: string; error?: string };

            if (state) app = await githubAuthService.consumeState(state);

            if (error || !code) {
                res.redirect(`${socialAppUrl(app)}/auth/login?error=github_auth_cancelled`);
                return;
            }

            const { profile, email } = await githubAuthService.exchangeCode(code);
            const user = await githubAuthService.findOrCreateUser(profile, email);

            if (!user.isActive) {
                res.redirect(`${socialAppUrl(app)}/auth/login?error=account_deactivated`);
                return;
            }

            await establishSocialLoginSession(req, res, user, app);
        } catch (err) {
            if (err instanceof AppError) {
                res.redirect(`${socialAppUrl(app)}/auth/login?error=github_auth_failed`);
                return;
            }
            next(err);
        }
    },
}