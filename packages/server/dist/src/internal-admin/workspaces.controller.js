import { internalAdminWorkspacesService } from "./workspaces.service.js";
import { adminAuditService } from "../admin-rbac/admin-audit.service.js";
export const internalAdminWorkspacesController = {
    async list(req, res, next) {
        try {
            const { page = 1, limit = 20, search } = req.query;
            res.json(await internalAdminWorkspacesService.list({ page: Number(page), limit: Number(limit), search: search }));
        }
        catch (err) {
            next(err);
        }
    },
    async getDetail(req, res, next) {
        try {
            res.json(await internalAdminWorkspacesService.getDetail(req.params.id));
        }
        catch (err) {
            next(err);
        }
    },
    async remove(req, res, next) {
        try {
            const workspaceId = req.params.id;
            await internalAdminWorkspacesService.delete(workspaceId);
            await adminAuditService.logAdminEvent({
                event: "WORKSPACE_DELETED", actorId: req.user.id,
                targetResourceType: "WORKSPACE", targetResourceId: workspaceId,
                ip: req.ip, userAgent: req.get("User-Agent"),
            });
            res.json({ message: "Workspace deleted" });
        }
        catch (err) {
            next(err);
        }
    },
};
