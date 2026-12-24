import crypto from "crypto";
import type { Request, Response, NextFunction } from "express";
import { authorizeValidator } from "../validators/authorize.validator.js";
import { authorizationCodeService } from "../services/authorization-code.service.js";
import { consentFlowService } from "../services/consent-flow.service.js";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../middleware/error.middleware.js";
import { env } from "../../lib/env.js";
import { auditService } from "../../audit/audit.service.js";
import { webhookService } from "../../webhooks/webhooks.service.js";
import { renderOAuthErrorPage } from "../oauth-error-page.js";
import { ssoService } from "../../sso/sso.service.js";
import { clientOAuthProviderService, SUPPORTED_OAUTH_PROVIDERS } from "../../clients/client-oauth-provider.service.js";

// The hosted login/choose-account page renders a "Continue with Google/GitHub" button purely
// off whichever methods are in this string — so a social method with no configured provider
// credentials must never reach it, or end users see a button that does nothing when clicked.
// Non-social methods (email/phone/username) never depend on provider credentials, so they
// always pass through as-is.
async function resolveAvailableSignInMethods(applicationId: string, signInMethods: string): Promise<string> {
    const methods = signInMethods.split(" ").filter(Boolean);
    const configured = await clientOAuthProviderService.listForClient(applicationId);
    const configuredProviders = new Set(configured.map((p) => p.provider));

    return methods
        .filter((m) => !(SUPPORTED_OAUTH_PROVIDERS as readonly string[]).includes(m) || configuredProviders.has(m))
        .join(" ");
}

export const authorizeController = {
    // Client hits /oauth/authorize
    // Validates all params, stores OAuth session in Redis, redirects to login UI
    async authorize(req: Request, res: Response, next: NextFunction) {
        try {
            const params = await authorizeValidator.validate(req.query as Record<string, unknown>);

            // Generate a session ID to track this OAuth flow
            const sessionId = crypto.randomUUID();

            const oauthSession = {
                // Internal OAuthClient row id (resolved from the wire client_id during
                // validation), not the raw public client_id — auth codes/tokens still key off
                // this. applicationId is stored alongside it since consent (Phase 2) is granted
                // per-Application, not per-OAuthClient — avoids an extra DB lookup at consent time.
                clientId: params.client.id,
                applicationId: params.client.applicationId,
                redirectUri: params.redirect_uri,
                state: params.state,
                codeChallenge: params.code_challenge,
                codeChallengeMethod: params.code_challenge_method,
                scope: params.scope,
                nonce: params.nonce,
            };

            // Store Oauth params in Redis, retrieved after user logs in (or, for the SSO
            // paths below, after the consent screen if new scopes are being requested)
            await authorizationCodeService.storeOAuthSession(sessionId, oauthSession);

            const availableSignInMethods = await resolveAvailableSignInMethods(
                params.client.applicationId,
                params.client.application.signInMethods
            );

            // SSO: does this browser already have one or more recognized AuthCore accounts
            // (signed in via this OAuth flow within the last 30 days)? If so, skip credentials
            // entirely and show the account picker instead of the login form — always shown,
            // even for a single account, so the user can always see/confirm which account
            // they're continuing as rather than being silently signed in.
            const recognizedAccounts = await ssoService.listAccounts(req);

            if (recognizedAccounts.length >= 1) {
                const chooseAccountUrl = new URL(`${env.OAUTH_URL}/choose-account`);
                chooseAccountUrl.searchParams.set("session_id", sessionId);
                chooseAccountUrl.searchParams.set("client_name", params.client.application.name);
                chooseAccountUrl.searchParams.set("scope", params.scope);
                chooseAccountUrl.searchParams.set("sign_in_methods", availableSignInMethods);
                chooseAccountUrl.searchParams.set("appearance", params.client.application.appearance);
                if (params.client.application.logoUri) {
                    chooseAccountUrl.searchParams.set("logo_uri", params.client.application.logoUri);
                }

                res.redirect(chooseAccountUrl.toString());
                return;
            }

            // No recognized accounts on this browser — redirect to the dedicated oauth
            // app's login page as before
            const loginUrl = new URL(`${env.OAUTH_URL}/login`);
            loginUrl.searchParams.set("session_id", sessionId);
            loginUrl.searchParams.set("client_name", params.client.application.name);
            loginUrl.searchParams.set("scope", params.scope);
            loginUrl.searchParams.set("sign_in_methods", availableSignInMethods);
            loginUrl.searchParams.set("appearance", params.client.application.appearance);
            if (params.client.application.logoUri) {
                loginUrl.searchParams.set("logo_uri", params.client.application.logoUri);
            }

            res.redirect(loginUrl.toString());
        } catch (err) {
            // This endpoint is a direct browser navigation (redirected here by the
            // third-party client), not an API call — show a readable page instead
            // of the JSON the error middleware sends to programmatic callers.
            if (err instanceof AppError) {
                renderOAuthErrorPage(res, err.statusCode, err.code, err.message);
                return;
            }
            next(err);
        }
    },

    // Called by accounts app after user logs in
    // User is now authenticated, check consent, then issue auth code.
    // The acting user is always req.user.id (set by the `authenticate` middleware from the
    // caller's own verified session/access token) — never a client-supplied value. See
    // docs/security/OAUTH-OIDC-SECURITY-REVIEW.md Finding OAUTH-01: this endpoint used to trust
    // a raw `user_id` field in the request body with no verification at all, allowing anyone to
    // complete another user's OAuth consent transaction.
    async callback(req: Request, res: Response, next: NextFunction) {
        try {
            const { session_id } = req.body as { session_id: string };
            const user_id = req.user!.id;

            if (!session_id) {
                throw new AppError(400, "invalid_request", "session_id required");
            }

            // Retrieve OAuth session from Redis
            const oauthSession = await authorizationCodeService.getOAuthSession(session_id);

            // This is a real, just-verified credential login — recognize this browser +
            // account for future silent SSO on /oauth/authorize (rolling 30-day window).
            await ssoService.recordLogin(req, res, user_id);

            const { redirect } = await consentFlowService.continueAuthorization({
                sessionId: session_id,
                oauthSession,
                userId: user_id,
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });

            res.json({ redirect });
        } catch (err) {
            next(err);
        }
    },

    // Called by accounts app after user approves consent. Same acting-user rule as callback()
    // above — req.user.id only, never a client-supplied user_id (Finding OAUTH-01).
    async consent(req: Request, res: Response, next: NextFunction) {
        try {
            const { session_id, approved_scopes } = req.body as {
                session_id: string;
                approved_scopes: string;
            };
            const user_id = req.user!.id;

            if (!session_id || !approved_scopes) {
                throw new AppError(400, "invalid_request", "session_id and approved_scopes required");
            }

            const oauthSession = await authorizationCodeService.getOAuthSession(session_id);

            // The user can narrow what the app asked for, never widen it: grant only approved
            // scopes that were actually requested (and so already checked against the client).
            const requested = oauthSession.scope.split(" ");
            const granted = [...new Set(approved_scopes.split(" ").filter((s) => requested.includes(s)))];
            if (granted.length === 0) {
                throw new AppError(400, "invalid_request", "approved_scopes must include at least one requested scope");
            }
            const approvedScopes = granted.join(" ");

            // Save consent — granted per-Application, covers every OAuth client under it.
            await prisma.userConsent.upsert({
                where: {
                    userId_applicationId: {
                        userId: user_id,
                        applicationId: oauthSession.applicationId,
                    },
                },
                update: {
                    scopes: approvedScopes,
                    isActive: true,
                    updatedAt: new Date(),
                },
                create: {
                    userId: user_id,
                    applicationId: oauthSession.applicationId,
                    scopes: approvedScopes,
                    isActive: true,
                },
            });

            await auditService.logConsentGranted(
                user_id,
                oauthSession.applicationId,
                approvedScopes,
                req.ip,
                req.get("User-Agent"),
                session_id
            );
            webhookService.deliverEventForApplication("consent.granted", oauthSession.applicationId, {
                clientId: oauthSession.clientId,
                userId: user_id,
                scopes: approvedScopes,
            });

            // Issue auth code
            const rawCode = await authorizationCodeService.generateCode({
                clientId: oauthSession.clientId,
                userId: user_id,
                redirectUri: oauthSession.redirectUri,
                scope: approvedScopes,
                codeChallenge: oauthSession.codeChallenge,
                codeChallengeMethod: oauthSession.codeChallengeMethod,
                nonce: oauthSession.nonce,
                correlationId: session_id,
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });

            await auditService.logAuthCodeGenerated(
                user_id,
                oauthSession.clientId,
                req.ip,
                req.get("User-Agent"),
                session_id
            );

            await authorizationCodeService.deleteOAuthSession(session_id);

            const redirectUrl = new URL(oauthSession.redirectUri);
            redirectUrl.searchParams.set("code", rawCode);
            redirectUrl.searchParams.set("state", oauthSession.state);

            res.json({ redirect: redirectUrl.toString() });
        } catch (err) {
            next(err);
        }
    },

    async deny(req: Request, res: Response, next: NextFunction) {
        try {
            const { session_id } = req.body as { session_id: string };

            if (!session_id) {
                throw new AppError(400, "invalid_request", "session_id required");
            }

            const oauthSession = await authorizationCodeService.getOAuthSession(session_id);

            const redirectUrl = new URL(oauthSession.redirectUri);
            redirectUrl.searchParams.set("error", "access_denied");
            redirectUrl.searchParams.set("error_description", "The user denied the request");

            if (oauthSession.state) {
                redirectUrl.searchParams.set("state", oauthSession.state);
            }

            await authorizationCodeService.deleteOAuthSession(session_id);

            res.json({ redirect: redirectUrl.toString() });
        } catch (err) {
            next(err);
        }
    },
};
