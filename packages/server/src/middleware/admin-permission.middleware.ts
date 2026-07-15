import type { Request, Response, NextFunction } from "express";
import { AppError } from "./error.middleware.js";
import { permissionService } from "../admin-rbac/permission.service.js";

// Gates entry into the Admin application itself — the user must hold at least one internal
// admin role, regardless of which specific permission a given route requires. Mount before
// requirePermission on every /internal-admin route.
export async function requireInternalAdmin(req: Request, _res: Response, next: NextFunction): Promise<void> {
    try {
        if (!req.user) {
            throw new AppError(401, "unauthorized", "Authentication required");
        }

        const isAdmin = await permissionService.isInternalAdmin(req.user.id);

        if (!isAdmin) {
            throw new AppError(403, "forbidden", "Internal admin access required");
        }

        next();
    } catch (err) {
        next(err);
    }
}

// Per instructions.md: "Never perform permission checks like if (user.role === 'ADMIN')."
// Every privileged internal-admin action must instead check a specific named permission, e.g.
// requirePermission("authcore.users.suspend").
export function requirePermission(permissionName: string) {
    return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
        try {
            if (!req.user) {
                throw new AppError(401, "unauthorized", "Authentication required");
            }

            const allowed = await permissionService.hasPermission(req.user.id, permissionName);

            if (!allowed) {
                throw new AppError(403, "forbidden", `Missing required permission: ${permissionName}`);
            }

            next();
        } catch (err) {
            next(err);
        }
    };
}
