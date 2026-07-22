import type { Request, Response, NextFunction } from "express"
import { tokenService } from "../token/index.js"
import { AppError } from "./error.middleware.js"
import { prisma } from "../lib/prisma.js";
import { sessionService } from "../session/session.service.js"
import { resolveAppType, appCookieNames, appCookiePath } from "../lib/app-type.js";

export const authenticate = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {

    try {

        const sessionToken = req.cookies?.session_token;
            
        if (!sessionToken) {
            throw new AppError(401, "missing_session", "Session token required")
        }

        const validSession = await sessionService.validateSession(sessionToken);

        if (!validSession.isValid) {
            throw new AppError(401, "missing_session", "Session token required")
        }

        const session = await prisma.userSession.findUnique({
            where: { sessionToken },
            include: { user: true },
        });
                
        if (session && !session.revokedAt && session.expiresAt > new Date()) {
            // Session is valid - authenticate using session's user
            req.user = {
                id: session.user.id,
                clientId: "system",
                scope: "openid profile email",
                role: session.user.role,
            };
                    
            // Update last active in background
            prisma.userSession.update({
                where: { id: session.id },
                data: { lastActiveAt: new Date() },
            }).catch(() => {});
        }
        

        const appType = resolveAppType(req);
        const { accessTokenName, refreshTokenName } = appCookieNames(appType);
        // Finding SESSION-02 (part 2) / Ticket SEC-046 — the admin app's cookies are Path-scoped
        // to /internal-admin, so the browser only ever attaches them there; console/accounts stay
        // Path=/ unchanged.
        const cookiePath = appCookiePath(appType);

        const token = req.cookies[accessTokenName];

        const refreshAccessToken = async () => {
            const rawRefreshToken = req.cookies[refreshTokenName];

            if (!rawRefreshToken) {
                throw new AppError(401, "missing_token", "Bearer token required");
            }

            const rotated = await tokenService.rotateCookieRefreshToken(
                rawRefreshToken,
                req.ip,
                req.get("User-Agent")
            );

            res.cookie(accessTokenName, rotated.accessToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
                path: cookiePath,
                maxAge: 15 * 60 * 1000,
            });

            res.cookie(refreshTokenName, rotated.refreshToken, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
                path: cookiePath,
                maxAge: 7 * 24 * 60 * 60 * 1000,
            });

            return {
                sub: rotated.sub,
                clientId: rotated.clientId,
                scope: rotated.scope,
                role: rotated.role,
            };
        };

        let payload;

        if (!token) {
            payload = await refreshAccessToken();
        } else {
            try {
                payload = await tokenService.verifyAccessToken(token);
            } catch (err) {
                if (err instanceof AppError && err.code === "token_expired") {
                    payload = await refreshAccessToken();
                } else {
                    throw err;
                }
            }
        }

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

// requireAdmin (legacy `req.user.role === "ADMIN"` gate) was removed by Ticket SEC-003
// (docs/security/SECURITY-REMEDIATION-BACKLOG.md, Finding TENANT-02) — every former call site
// now uses requireInternalAdmin / permissionService.isInternalAdmin from
// middleware/admin-permission.middleware.js and admin-rbac/permission.service.js, which check
// the AdminUserRole grant table instead of this unaudited field.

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