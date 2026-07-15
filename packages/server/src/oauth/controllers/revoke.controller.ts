
import type { Request, Response, NextFunction } from "express";
import { tokenService } from "../../token/index.js";
import { auditService } from "../../audit/audit.service.js";
import { webhookService } from "../../webhooks/webhooks.service.js";

export const revokeController = {

    async revoke(req: Request, res: Response, next: NextFunction) {

        try {

            const { token, token_type_hint } = req.body as {
                token: string;
                token_type_hint?: string;
            };

            if (!token) {
                res.status(400).json({ error: "invalid_request", message: "token is required" });
                return;
            }

            const tokenType = token_type_hint === "refresh_token" ? "REFRESH" : "ACCESS";

            const revoked = await tokenService.revokeToken(token, tokenType);

            if (revoked) {
                await auditService.logTokenRevoked(revoked.userId, revoked.oauthClientId, req.ip, req.get("User-Agent"));
                webhookService.deliverEventForClient("token.revoked", revoked.oauthClientId, { clientId: revoked.oauthClientId, userId: revoked.userId });
            }

            // RFC 7009 - always return 200 even if token didnt exist
            res.status(200).json({ message: "Token revoked" });
        } catch (err) {
            next(err);
        }
    },
};