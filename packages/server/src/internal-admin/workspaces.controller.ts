import type { Request, Response, NextFunction } from "express";
import { internalAdminWorkspacesService } from "./workspaces.service.js";
import { adminAuditService } from "../admin-rbac/admin-audit.service.js";

export const internalAdminWorkspacesController = {
    async list(req: Request, res: Response, next: NextFunction) {
        try {
            const { page = 1, limit = 20, search } = req.query;
            res.json(
                await internalAdminWorkspacesService.list({
                    page: Number(page),
                    limit: Number(limit),
                    search: search as string,
                })
            );
        } catch (err) {
            next(err);
        }
    },

    async getDetail(req: Request, res: Response, next: NextFunction) {
        try {
            res.json(await internalAdminWorkspacesService.getDetail(req.params.id as string));
        } catch (err) {
            next(err);
        }
    },

    async remove(req: Request, res: Response, next: NextFunction) {
        try {
            const workspaceId = req.params.id as string;
            await internalAdminWorkspacesService.delete(workspaceId);
            await adminAuditService.logAdminEvent({
                event: "WORKSPACE_DELETED",
                actorId: req.user!.id,
                targetResourceType: "WORKSPACE",
                targetResourceId: workspaceId,
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });
            res.json({ message: "Workspace deleted" });
        } catch (err) {
            next(err);
        }
    },
};
