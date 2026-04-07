import crypto from "crypto"
import type { Request, Response, NextFunction } from "express"
import { authorizeValidator } from "../validators/authorize.validator"
import { authorizationCodeService } from "../services/authorization-code.service"
import { prisma } from "../../lib/prisma"
import { AppError } from "../../middleware/error.middleware"
import { env } from "../../lib/env"
import { auditService } from "../../audit/audit.service"

export const authorizeController = {

    // Client hits /oauth/authorize
    // Validates all params, stores OAuth session in Redis, redirects to login UI
    async authorize(req: Request, res: Response, next: NextFunction) {

        try {

            const params = await authorizeValidator.validate(req.query as Record<string, unknown>);

            // Generate a session ID to track this OAuth flow
            const sessionId = crypto.randomUUID();

            // Store Oauth params in Redis, retrieved after user logs in
            await authorizationCodeService.storeOAuthSession(sessionId, {
                clientId: params.client_id,
                redirectUri: params.redirect_uri,
                state: params.state,
                codeChallenge: params.code_challenge,
                codeChallengeMethod: params.code_challenge_method,
                scope: params.scope,
                nonce: params.nonce,
            });

            // Redirect to accounts app OAuth login page 
            const loginUrl = new URL(`${env.ACCOUNTS_URL}/oauth/login`);
            loginUrl.searchParams.set("session_id", sessionId);
            loginUrl.searchParams.set("client_name", params.client.name);
            loginUrl.searchParams.set("scope", params.scope);

            res.redirect(loginUrl.toString());
        } catch (err) {
            next(err);
        }
    },

    // Called by accounts app after user logs in 
    // User is now authenticated, check consent, then issue auth code
    async callback(req: Request, res: Response, next: NextFunction) {

        try {

            const { session_id, user_id } = req.body as {
                session_id: string;
                user_id: string;
            };

            if (!session_id || !user_id) {
                throw new AppError(400, "invalid_request", "session_id and user_id required");
            }

            // Retrieve OAuth session from Redis
            const oauthSession = await authorizationCodeService.getOAuthSession(session_id);

            // Check if user has already granted consent for this client + scope
            const existingConsent = await prisma.userConsent.findUnique({
                where: { userId_clientId: { userId: user_id, clientId: oauthSession.clientId } },
            });

            const hasFullConsent = existingConsent?.isActive && oauthSession.scope.split(" ").every((s) => existingConsent.scopes.split(" ").includes(s));

            if (!hasFullConsent) {

                // Redirect to consent screen, session_id carries the Oauth params
                const consentUrl = new URL(`${env.ACCOUNTS_URL}/oauth/consent`);
                consentUrl.searchParams.set("session_id", session_id);
                consentUrl.searchParams.set("user_id", user_id);
                consentUrl.searchParams.set("client_name", (await prisma.client.findUnique({ where: { id: oauthSession.clientId}, select: { name: true } }))?.name ?? "Unknown App");
                consentUrl.searchParams.set("scope", oauthSession.scope)

                return res.json({ redirect: consentUrl.toString() });
            }

            // Consent already granted - issue auth code directly
            const rawCode = await authorizationCodeService.generateCode({
                clientId: oauthSession.clientId,
                userId: user_id,
                redirectUri: oauthSession.redirectUri,
                scope: oauthSession.scope,
                codeChallenge: oauthSession.codeChallenge,
                codeChallengeMethod: oauthSession.codeChallengeMethod,
                nonce: oauthSession.nonce,
            });

            await authorizationCodeService.deleteOAuthSession(session_id);

            const redirectUrl = new URL(oauthSession.redirectUri);
            redirectUrl.searchParams.set("code", rawCode);
            redirectUrl.searchParams.set("state", oauthSession.state);

            res.json({ redirect: redirectUrl.toString() });
        } catch (err) {
            next(err);
        }
    },

    // Called by accounts app after user approves consent
    async consent(req: Request, res: Response, next: NextFunction) {

        try {

            const { session_id, user_id, approved_scopes } = req.body as {
                session_id: string;
                user_id: string;
                approved_scopes: string;
            };

            if (!session_id || !user_id || !approved_scopes) {
                throw new AppError(400, "invalid_request", "session_id, user_id, and approved_scopes required");
            }

            const oauthSession = await authorizationCodeService.getOAuthSession(session_id);

            // Save consent
            await prisma.userConsent.upsert({
                where: {
                    userId_clientId: {
                        userId: user_id,
                        clientId: oauthSession.clientId,
                    },
                },
                update: {
                    scopes: approved_scopes,
                    isActive: true,
                    updatedAt: new Date(),
                },
                create: {
                    userId: user_id,
                    clientId: oauthSession.clientId,
                    scopes: approved_scopes,
                    isActive: true,
                },
            });

            await auditService.logConsentGranted(user_id, oauthSession.clientId, approved_scopes);

            // Issue auth code
            const rawCode = await authorizationCodeService.generateCode({
                clientId: oauthSession.clientId,
                userId: user_id,
                redirectUri: oauthSession.redirectUri,
                scope: approved_scopes,
                codeChallenge: oauthSession.codeChallenge,
                codeChallengeMethod: oauthSession.codeChallengeMethod,
                nonce: oauthSession.nonce,
            });

            await auditService.logAuthCodeGenerated(user_id, oauthSession.clientId, req.ip, req.get("User-Agent"));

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

            const { session_id} = req.body as { session_id: string };

            if (!session_id) {
                throw new AppError(400, "invalid_request", "session_id required")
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
    }
};
