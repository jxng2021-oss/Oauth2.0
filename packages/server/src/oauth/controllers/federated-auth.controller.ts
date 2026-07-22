import type { Request, Response, NextFunction } from "express";
import { federatedIdentityService } from "../services/federated-identity.service.js";
import { authorizationCodeService } from "../services/authorization-code.service.js";
import { consentFlowService } from "../services/consent-flow.service.js";
import { ssoService } from "../../sso/sso.service.js";
import { AppError } from "../../middleware/error.middleware.js";
import { renderOAuthErrorPage } from "../oauth-error-page.js";
import { sessionService } from "../../session/session.service.js";
import { tokenService } from "../../token/index.js";
import { systemClientService } from "../../clients/system-client.service.js";
import { appCookieNames, appCookiePath } from "../../lib/app-type.js";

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

            // The password-login path (auth.controller.ts::login) mints a session and sets the
            // app-scoped access/refresh token cookies before the browser ever reaches /consent —
            // this handler previously did neither, leaving nothing for /oauth/consent's (and
            // /oauth/callback's) `authenticate` middleware (oauth-auth.middleware.ts) to read.
            // That gap was invisible before Ticket SEC-006 added `authenticate` to those routes
            // (it used to trust a client-supplied user_id with no session check at all) — it only
            // became a hard failure once that check started actually requiring a token.
            //
            // appType is hardcoded to "oauth" rather than derived via resolveAppType(req): this
            // handler is invoked by the *provider's* redirect (e.g. accounts.google.com), so
            // req.headers.origin/referer reflect Google, not the oauth app — origin-based
            // inference would incorrectly fall back to "accounts" here. This controller is
            // exclusively the third-party-app hosted login flow's "Continue with Google/GitHub"
            // handler (never accounts/console's own dashboard social login, which is handled
            // separately by auth.controller.ts's establishSocialLoginSession), so "oauth" is
            // always correct regardless of what this specific request's Origin/Referer say.
            const systemClient = await systemClientService.getGlobalSystemClient();
            const sessionToken = await sessionService.createSession(user.id, req.get("User-Agent"), req.ip);
            const tokens = await tokenService.IssueDirectLoginTokenSet({
                userId: user.id,
                oauthClientId: systemClient.id,
                publicClientId: systemClient.clientId,
                role: user.role,
                email: user.email,
            });

            const isProd = process.env.NODE_ENV === "production";
            const { accessTokenName, refreshTokenName } = appCookieNames("oauth");
            const cookiePath = appCookiePath("oauth");

            res.cookie("session_token", sessionToken, {
                httpOnly: true,
                secure: isProd,
                sameSite: isProd ? "none" : "lax",
                maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
            });

            res.cookie(accessTokenName, tokens.accessToken, {
                httpOnly: true,
                secure: isProd,
                sameSite: isProd ? "none" : "lax",
                path: cookiePath,
                maxAge: 15 * 60 * 1000, // 15 mins
            });

            res.cookie(refreshTokenName, tokens.refreshToken, {
                httpOnly: true,
                secure: isProd,
                sameSite: isProd ? "none" : "lax",
                path: cookiePath,
                maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
            });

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
