import type { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { userServices } from "./user.service.js";
import { mfaService } from "./mfa.service.js";
import { tokenService } from "../token/index.js";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../middleware/error.middleware.js";
import { z } from "zod";
import { auditService } from "../audit/audit.service.js";
import { sessionService } from "../session/session.service.js";
import { googleAuthService, type ConsoleApp } from "./google-auth.service.js";
import { githubAuthService } from "./github-auth.service.js";
import { systemClientService } from "../clients/system-client.service.js";
import { passkeyRepository } from "../passkeys/passkey.repository.js";
import { authorizationCodeService } from "../oauth/services/authorization-code.service.js";
import { markSecurityFeatureSatisfied } from "../oauth/services/consent-flow.service.js";
import { clientRepository } from "../clients/client.repository.js";
import { resolveAppType, appCookieNames, appCookiePath } from "../lib/app-type.js";
import { env } from "../lib/env.js";
import { ssoService } from "../sso/sso.service.js";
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
        // Finding SESSION-08, Ticket SEC-053 — matches session.service.ts's SESSION_TTL, the
        // actual server-side expiry backing this cookie's value.
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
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
            const body = loginSchema.safeParse(req.body);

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
                // Finding SESSION-07/MFA-05, Ticket SEC-052 — previously this pending-MFA state
                // was keyed by bare userId alone, with no proof that whoever completes step 2 is
                // continuing the SAME login attempt that completed step 1 (unlike the OAuth-flow
                // security-step surface's sessionId:userId-scoped binding). A server-issued,
                // single-use, unguessable challengeToken now stands in as the actual lookup key
                // — verifyMfa requires it back and derives the pending userId from the token's
                // own stored value, not from whatever userId the client separately asserts.
                const { redis } = await import("../lib/redis.js");
                const challengeToken = crypto.randomBytes(32).toString("hex");
                const pendingKey = `mfa:pending:${challengeToken}`;
                await redis.setex(pendingKey, 300, JSON.stringify({ userId: user.id }));

                // A registered passkey overrides the TOTP step entirely — the frontend prompts
                // for the passkey instead of a 6-digit code when one exists.
                const hasPasskey = (await passkeyRepository.countByUserId(user.id)) > 0;

                res.json({
                    mfaRequired: true,
                    userId: user.id,
                    challengeToken,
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
                sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
                // Finding SESSION-08, Ticket SEC-053 — matches session.service.ts's SESSION_TTL,
                // the actual server-side expiry backing this cookie's value.
                maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
            });

            const loginAppType = resolveAppType(req);
            const { accessTokenName, refreshTokenName } = appCookieNames(loginAppType);
            // Finding SESSION-02 (part 2) / Ticket SEC-046 — Path-scoped so the admin app's
            // access/refresh cookies are only ever attached by the browser to /internal-admin/*
            // requests, never /users/* or any other app's requests.
            const cookiePath = appCookiePath(loginAppType);

            res.cookie(accessTokenName, tokens.accessToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
                path: cookiePath,
                maxAge: 15 * 60 * 1000, // 15 mins
            });

            res.cookie(refreshTokenName, tokens.refreshToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
                path: cookiePath,
                maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
            });

            await auditService.logLogin(user.id, req.ip, req.get("User-Agent"));

            res.json({ user: userServices.sanitize(user) });
        } catch (err) {
            next(err);
        }
    },

    async verifyMfa(req: Request, res: Response, next: NextFunction) {
        try {
            const { userId, totpCode, backupCode, sessionId, challengeToken } = req.body as {
                userId: string;
                // Exactly one of these two is required — a user who's lost their authenticator
                // device can complete this step with a backup code instead of a TOTP code. This
                // was previously TOTP-only, with no recovery path back into the account at all
                // once the authenticator was unavailable (backup codes existed and were shown at
                // enrollment, but nothing on the login path ever accepted one).
                totpCode?: string;
                backupCode?: string;
                // Present when this verification is completing a hosted /oauth/authorize login
                // rather than a plain dashboard sign-in — see the sessionId branch below.
                sessionId?: string;
                // Finding SESSION-07/MFA-05, Ticket SEC-052 — the server-issued, single-use
                // token login()'s response returned for this specific attempt; required so step
                // 2 can only be completed by whoever actually received step 1's response, not by
                // anyone who merely knows a valid userId + TOTP/backup code.
                challengeToken: string;
            };

            if (!userId || !challengeToken || (!totpCode && !backupCode) || (totpCode && backupCode)) {
                throw new AppError(
                    400,
                    "validation_error",
                    "userId, challengeToken, and exactly one of totpCode or backupCode are required"
                );
            }

            // Check pending MFA state in Redis — looked up by the challenge token, not by
            // userId, so completing step 2 requires continuity with the specific step-1 attempt
            // that issued this exact token.
            const { redis } = await import("../lib/redis.js");
            const pendingKey = `mfa:pending:${challengeToken}`;
            const pendingRaw = await redis.get(pendingKey);

            // Same generic error for "no such pending state" and "token belongs to a different
            // user" below — deliberately not distinguished in the response, so a caller can't
            // use this endpoint to probe which is true; the distinct audit log is where this
            // gets flagged as a potential attack signal instead (per the ticket's own
            // observability requirement).
            if (!pendingRaw) {
                await auditService.logMfaChallengeInvalid(userId, req.ip, req.get("User-Agent"));
                throw new AppError(401, "invalid_state", "MFA session expired or invalid");
            }

            const pending = JSON.parse(pendingRaw) as { userId: string };

            if (pending.userId !== userId) {
                await auditService.logMfaChallengeInvalid(userId, req.ip, req.get("User-Agent"));
                throw new AppError(401, "invalid_state", "MFA session expired or invalid");
            }

            // mfaService.verifyBackupCode atomically consumes the code on a match (Finding
            // MFA-03, Ticket SEC-029) — single-use is enforced there regardless of which entry
            // point calls it.
            const valid = backupCode
                ? await mfaService.verifyBackupCode(userId, backupCode)
                : await mfaService.verifyTotp(userId, totpCode!);

            if (!valid) {
                await auditService.logMfaEvent(userId, "MFA_FAILED", req.ip, req.get("User-Agent"));
                throw new AppError(
                    401,
                    backupCode ? "invalid_backup_code" : "invalid_totp",
                    backupCode ? "Invalid or already-used backup code" : "Invalid TOTP code"
                );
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
                sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
                // Finding SESSION-08, Ticket SEC-053 — matches session.service.ts's SESSION_TTL,
                // the actual server-side expiry backing this cookie's value.
                maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
            });

            const mfaAppType = resolveAppType(req);
            const { accessTokenName, refreshTokenName } = appCookieNames(mfaAppType);
            const cookiePath = appCookiePath(mfaAppType);

            res.cookie(accessTokenName, tokens.accessToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
                path: cookiePath,
                maxAge: 15 * 60 * 1000, // 15 mins
            });

            res.cookie(refreshTokenName, tokens.refreshToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === "production",
                sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
                path: cookiePath,
                maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
            });

            res.json({ user: userServices.sanitize(user), ...tokens });
        } catch (err) {
            next(err);
        }
    },

    async logout(req: Request, res: Response, next: NextFunction) {
        try {
            const logoutAppType = resolveAppType(req);
            const { accessTokenName, refreshTokenName } = appCookieNames(logoutAppType);

            const refresh_token = req.cookies[refreshTokenName];

            if (refresh_token) {
                const revoked = await tokenService.revokeToken(refresh_token, "REFRESH");
                if (revoked) {
                    await auditService.logTokenRevoked(
                        revoked.userId,
                        revoked.oauthClientId,
                        req.ip,
                        req.get("User-Agent")
                    );
                }
            }

            const session_token = req.cookies?.session_token;

            if (session_token) {
                await sessionService.revokeSessionByToken(session_token);
                await auditService.logSessionRevoked(req.user!.id, "logout", req.ip, req.get("User-Agent"));
            }

            // Finding SESSION-01 / Ticket SEC-044 — without this, "logout" only ended this one
            // app's session/refresh-token, while the browser's SSO account-picker entry stayed
            // live, letting the account be silently re-authenticated via /oauth/authorize's
            // account picker with no further credential check.
            const ssoRevoked = await ssoService.revokeAccount(req, req.user!.id);
            if (ssoRevoked) {
                await auditService.logSsoSessionRevoked(req.user!.id, req.ip, req.get("User-Agent"));
            }

            const isProd = process.env.NODE_ENV === "production";

            const clearOptions = {
                httpOnly: true,
                secure: isProd,
                sameSite: (isProd ? "none" : "lax") as "none" | "lax",
                path: "/",
            };

            // Finding SESSION-02 (part 2) / Ticket SEC-046 — must clear the app-scoped cookie
            // using the SAME path it was set with (path is part of a cookie's identity for the
            // browser); session_token is deliberately unscoped (shared across every app by
            // design, the SSO/dashboard session) and keeps path=/.
            res.clearCookie(accessTokenName, { ...clearOptions, path: appCookiePath(logoutAppType) });
            res.clearCookie(refreshTokenName, { ...clearOptions, path: appCookiePath(logoutAppType) });
            res.clearCookie("session_token", clearOptions);

            res.json({ message: "Logged out successfully" });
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

            // The one-time state is what ties this callback to a sign-in this browser started (and
            // carries its PKCE verifier). Without it, anyone could send a victim here with a code
            // for the attacker's own account and sign the victim into it (login CSRF), so a
            // missing state is a failed sign-in, never "no check".
            if (!state) {
                res.redirect(`${socialAppUrl(app)}/auth/login?error=google_auth_failed`);
                return;
            }

            const consumed = await googleAuthService.consumeState(state);
            app = consumed.app;
            const codeVerifier = consumed.codeVerifier;

            if (error || !code) {
                res.redirect(`${socialAppUrl(app)}/auth/login?error=google_auth_cancelled`);
                return;
            }

            const profile = await googleAuthService.exchangeCode(code, codeVerifier);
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

            // The one-time state is what ties this callback to a sign-in this browser started (and
            // carries its PKCE verifier). Without it, anyone could send a victim here with a code
            // for the attacker's own account and sign the victim into it (login CSRF), so a
            // missing state is a failed sign-in, never "no check".
            if (!state) {
                res.redirect(`${socialAppUrl(app)}/auth/login?error=github_auth_failed`);
                return;
            }

            const consumed = await githubAuthService.consumeState(state);
            app = consumed.app;
            const codeVerifier = consumed.codeVerifier;

            if (error || !code) {
                res.redirect(`${socialAppUrl(app)}/auth/login?error=github_auth_cancelled`);
                return;
            }

            const { profile, email } = await githubAuthService.exchangeCode(code, codeVerifier);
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
};
