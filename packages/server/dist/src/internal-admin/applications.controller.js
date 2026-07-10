import { internalAdminApplicationsService } from "./applications.service";
import { adminAuditService } from "../admin-rbac/admin-audit.service";
export const internalAdminApplicationsController = {
    async list(req, res, next) {
        try {
            const { page = 1, limit = 20, search } = req.query;
            res.json(await internalAdminApplicationsService.list({ page: Number(page), limit: Number(limit), search: search }));
        }
        catch (err) {
            next(err);
        }
    },
    async getDetail(req, res, next) {
        try {
            res.json(await internalAdminApplicationsService.getDetail(req.params.id));
        }
        catch (err) {
            next(err);
        }
    },
    async disable(req, res, next) {
        try {
            const application = await internalAdminApplicationsService.setActive(req.params.id, false);
            await adminAuditService.logAdminEvent({
                event: "APPLICATION_DISABLED", actorId: req.user.id,
                targetResourceType: "APPLICATION", targetResourceId: application.id,
                ip: req.ip, userAgent: req.get("User-Agent"),
            });
            res.json({ message: "Application disabled", application });
        }
        catch (err) {
            next(err);
        }
    },
    async enable(req, res, next) {
        try {
            const application = await internalAdminApplicationsService.setActive(req.params.id, true);
            await adminAuditService.logAdminEvent({
                event: "APPLICATION_ENABLED", actorId: req.user.id,
                targetResourceType: "APPLICATION", targetResourceId: application.id,
                ip: req.ip, userAgent: req.get("User-Agent"),
            });
            res.json({ message: "Application enabled", application });
        }
        catch (err) {
            next(err);
        }
    },
    async remove(req, res, next) {
        try {
            const applicationId = req.params.id;
            await internalAdminApplicationsService.delete(applicationId);
            await adminAuditService.logAdminEvent({
                event: "APPLICATION_DISABLED", outcome: "SUCCESS", actorId: req.user.id,
                targetResourceType: "APPLICATION", targetResourceId: applicationId,
                metadata: { deleted: true },
                ip: req.ip, userAgent: req.get("User-Agent"),
            });
            res.json({ message: "Application deleted" });
        }
        catch (err) {
            next(err);
        }
    },
    async listOAuthClients(req, res, next) {
        try {
            const { page = 1, limit = 20 } = req.query;
            res.json(await internalAdminApplicationsService.listOAuthClients({ page: Number(page), limit: Number(limit) }));
        }
        catch (err) {
            next(err);
        }
    },
    async getOAuthClientDetail(req, res, next) {
        try {
            res.json(await internalAdminApplicationsService.getOAuthClientDetail(req.params.id));
        }
        catch (err) {
            next(err);
        }
    },
    async disableOAuthClient(req, res, next) {
        try {
            const client = await internalAdminApplicationsService.setOAuthClientEnabled(req.params.id, false);
            res.json({ message: "OAuth client disabled", client });
        }
        catch (err) {
            next(err);
        }
    },
    async enableOAuthClient(req, res, next) {
        try {
            const client = await internalAdminApplicationsService.setOAuthClientEnabled(req.params.id, true);
            res.json({ message: "OAuth client enabled", client });
        }
        catch (err) {
            next(err);
        }
    },
    async removeOAuthClient(req, res, next) {
        try {
            const oauthClientId = req.params.id;
            await internalAdminApplicationsService.deleteOAuthClient(oauthClientId);
            await adminAuditService.logAdminEvent({
                event: "OAUTH_CLIENT_DELETED", actorId: req.user.id,
                targetResourceType: "OAUTH_CLIENT", targetResourceId: oauthClientId,
                ip: req.ip, userAgent: req.get("User-Agent"),
            });
            res.json({ message: "OAuth client deleted" });
        }
        catch (err) {
            next(err);
        }
    },
};
