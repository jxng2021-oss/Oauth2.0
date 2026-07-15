import type { Request, Response, NextFunction } from "express";
import { ssoService } from "./sso.service.js";
import { authorizationCodeService } from "../oauth/services/authorization-code.service.js";
import { consentFlowService } from "../oauth/services/consent-flow.service.js";
import { AppError } from "../middleware/error.middleware.js";

export const ssoController = {

    // Lists accounts recognized as recently signed in on this browser, for the
    // account-picker page to render.
    async listAccounts(req: Request, res: Response, next: NextFunction) {

        try {
            const accounts = await ssoService.listAccounts(req);

            res.json({
                accounts: accounts.map((a) => ({
                    userId: a.userId,
                    email: a.email,
                    givenName: a.givenName,
                    familyName: a.familyName,
                    picture: a.picture,
                })),
            });
        } catch (err) {
            next(err);
        }
    },

    // Called when the user picks one of the recognized accounts on the account-picker page
    async selectAccount(req: Request, res: Response, next: NextFunction) {

        try {

            const { session_id, user_id } = req.body as { session_id: string; user_id: string };

            if (!session_id || !user_id) {
                throw new AppError(400, "invalid_request", "session_id and user_id required");
            }

            // Only allow continuing as an account this browser was actually recognized
            // for — a request can't just claim an arbitrary user_id it was never signed
            // into on this browser.
            const recognized = await ssoService.isRecognized(req, user_id);

            if (!recognized) {
                throw new AppError(403, "invalid_grant", "That account is not recognized on this browser");
            }

            const oauthSession = await authorizationCodeService.getOAuthSession(session_id);

            const { redirect } = await consentFlowService.continueAuthorization({
                sessionId: session_id,
                oauthSession,
                userId: user_id,
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });

            await ssoService.recordLogin(req, res, user_id);

            res.json({ redirect });
        } catch (err) {
            next(err);
        }
    },
};
