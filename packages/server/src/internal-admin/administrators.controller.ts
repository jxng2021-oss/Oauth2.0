import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { AppError } from "../middleware/error.middleware.js";
import { internalAdminAdministratorsService } from "./administrators.service.js";
import { adminAuditService } from "../admin-rbac/admin-audit.service.js";

const assignRoleSchema = z.object({
    userId: z.string().min(1),
    roleId: z.string().min(1),
});

export const internalAdminAdministratorsController = {
    async list(req: Request, res: Response, next: NextFunction) {
        try {
            res.json(await internalAdminAdministratorsService.listAdministrators());
        } catch (err) {
            next(err);
        }
    },

    async listRoles(req: Request, res: Response, next: NextFunction) {
        try {
            res.json(await internalAdminAdministratorsService.listRoles());
        } catch (err) {
            next(err);
        }
    },

    async listPermissions(req: Request, res: Response, next: NextFunction) {
        try {
            res.json(internalAdminAdministratorsService.listPermissionCatalog());
        } catch (err) {
            next(err);
        }
    },

    async assignRole(req: Request, res: Response, next: NextFunction) {
        try {
            const body = assignRoleSchema.safeParse(req.body);
            if (!body.success) throw new AppError(400, "validation_error", body.error.issues[0].message);

            await internalAdminAdministratorsService.assignRole(body.data.userId, body.data.roleId, req.user!.id);

            await adminAuditService.logAdminEvent({
                event: "ROLE_ASSIGNED",
                actorId: req.user!.id,
                targetUserId: body.data.userId,
                targetResourceType: "ADMIN_ROLE",
                targetResourceId: body.data.roleId,
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });

            res.json({ message: "Role assigned" });
        } catch (err) {
            next(err);
        }
    },

    async removeRole(req: Request, res: Response, next: NextFunction) {
        try {
            const userId = req.params.userId as string;
            const roleId = req.params.roleId as string;

            await internalAdminAdministratorsService.removeRole(userId, roleId);

            await adminAuditService.logAdminEvent({
                event: "ROLE_REMOVED",
                actorId: req.user!.id,
                targetUserId: userId,
                targetResourceType: "ADMIN_ROLE",
                targetResourceId: roleId,
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });

            res.json({ message: "Role removed" });
        } catch (err) {
            next(err);
        }
    },
};
