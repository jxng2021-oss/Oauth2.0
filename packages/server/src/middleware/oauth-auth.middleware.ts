import type { Request, Response, NextFunction } from "express"
import { tokenService } from "../token/index.js"
import { AppError } from "./error.middleware.js"
import { resolveAppType, appCookieNames } from "../lib/app-type.js"

export const authenticate = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {

    try {
        // Third-party OAuth clients (e.g. apps using @authcore/sdk) authenticate with a
        // standard `Authorization: Bearer <token>` header. First-party apps (accounts,
        // console) instead carry their access token in an httpOnly cookie. Check the
        // standard header first, then fall back to the first-party cookie.
        let token: string | undefined;

        const authHeader = req.headers.authorization;
        if (authHeader?.startsWith("Bearer ")) {
            token = authHeader.slice("Bearer ".length).trim();
        }

        if (!token) {
            const { accessTokenName } = appCookieNames(resolveAppType(req));
            token = req.cookies[accessTokenName];
        }

        if (!token) {
            throw new AppError(401, "missing_token", "Bearer token required");
        }

        const payload = await tokenService.verifyAccessToken(token);

        req.user = {
            id: payload.sub,
            clientId: payload.clientId,
            scope: payload.scope,
            role: payload.role,
        };

        next();
    } catch (err) {
        next(err)
    }
};

// requireAdmin was removed by Ticket SEC-003 (docs/security/SECURITY-REMEDIATION-BACKLOG.md,
// Finding TENANT-02) — this export had zero importers anywhere in the codebase (it was a dead
// duplicate of auth.middleware.ts's own requireAdmin, also removed by the same ticket).

export const requireScope = (...scopes: string[]) => {

    return (req: Request, _res: Response, next: NextFunction): void => {

        if (!req.user) {
            return next(new AppError(401, "unauthorized", "Authentication required"));
        }

        const userScopes = req.user.scope.split(" ");
        const hasScope = scopes.every((s) => userScopes.includes(s));

        if (!hasScope) {
            return next(new AppError(403, "insufficient_scope", `Required scopes: ${scopes.join(", ")}`));
        }

        next();
    };
};