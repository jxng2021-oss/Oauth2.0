import type { Request, Response, NextFunction } from "express"
import { tokenService } from "../token"
import { AppError } from "./error.middleware"

export const authenticate = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {

    try {

        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            throw new AppError(401, "missing_token", "Authorization header required");
        }

        const token = authHeader.split(" ")[1];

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

export const requireAdmin = (
    req: Request,
    _res: Response,
    next: NextFunction
): void => {

    if (!req.user) {
        return next(new AppError(401, "unauthorized", "Authentication required"));
    }

    if (req.user.role !== "ADMIN") {
        return next(new AppError(403, "forbidden", "Admin access required"));
    }

    next();
};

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