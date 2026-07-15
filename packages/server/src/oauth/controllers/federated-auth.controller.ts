import type { Request, Response, NextFunction } from "express";
import { federatedIdentityService } from "../services/federated-identity.service.js";
import { authorizationCodeService } from "../services/authorization-code.service.js";
import { consentFlowService } from "../services/consent-flow.service.js";
import { ssoService } from "../../sso/sso.service.js";
import { AppError } from "../../middleware/error.middleware.js";
import { renderOAuthErrorPage } from "../oauth-error-page.js";

// Single, provider-agnostic broker between a developer's application and Google/GitHub —
// the developer's app never talks to the provider directly, and the provider only ever sees
// the developer's own OAuth app, never AuthCore's. See federated-identity.service.ts.
//
// Both endpoints here are hit by direct browser navigation (redirected by the hosted login
// page, then by the provider itself), not XHR — so failures render a readable error page
// instead of the JSON the rest of the API returns.
export const federatedAuthController = {

    // Hosted login page's "Continue with Google/GitHub" button navigates here.
    async start(req: Request, res: Response, next: NextFunction) {

        try {

            const provider = req.params.provider as string;
            const sessionId = req.query.session_id as string | undefined;

            if (!sessionId) {
                throw new AppError(400, "invalid_request", "session_id is required");
            }

            const url = await federatedIdentityService.buildStartUrl(provider, sessionId);

            res.redirect(url);
        } catch (err) {
            if (err instanceof AppError) {
                renderOAuthErrorPage(res, err.statusCode, err.code, err.message);
                return;
            }
            next(err);
        }
    },

    // Google/GitHub redirects the browser back here after the user approves (or denies) access.
    async callback(req: Request, res: Response, next: NextFunction) {

        try {

            const provider = req.params.provider as string;
            const { code, state, error, error_description } = req.query as {
                code?: string;
                state?: string;
                error?: string;
                error_description?: string;
            };

            if (!state) {
                throw new AppError(400, "invalid_request", "state is required");
            }

            if (error) {
                throw new AppError(401, error, error_description ?? `${provider} sign-in was cancelled or denied`);
            }

            if (!code) {
                throw new AppError(400, "invalid_request", "code is required");
            }

            const { user, sessionId } = await federatedIdentityService.completeCallback(provider, code, state);

            // Same trust signal as a just-verified password login — recognize this browser +
            // account for future silent SSO on /oauth/authorize.
            await ssoService.recordLogin(req, res, user.id);

            const oauthSession = await authorizationCodeService.getOAuthSession(sessionId);

            const { redirect } = await consentFlowService.continueAuthorization({
                sessionId,
                oauthSession,
                userId: user.id,
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });

            res.redirect(redirect);
        } catch (err) {
            if (err instanceof AppError) {
                renderOAuthErrorPage(res, err.statusCode, err.code, err.message);
                return;
            }
            next(err);
        }
    },
};
