import type { Request, Response, NextFunction } from "express";
import { tokenService } from "../../token";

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

            await tokenService.revokeToken(token, tokenType);

            // RFC 7009 - always return 200 even if token didnt exist
            res.status(200).json({ message: "Token revoked" });
        } catch (err) {
            next(err);
        }
    },
};