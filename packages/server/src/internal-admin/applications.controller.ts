import type { Request, Response, NextFunction } from "express";
import { internalAdminApplicationsService } from "./applications.service.js";
import { adminAuditService } from "../admin-rbac/admin-audit.service.js";

export const internalAdminApplicationsController = {

    async list(req: Request, res: Response, next: NextFunction) {
        try {
            const { page = 1, limit = 20, search } = req.query;
            res.json(await internalAdminApplicationsService.list({ page: Number(page), limit: Number(limit), search: search as string }));
        } catch (err) {
            next(err);
        }
    },

    async getDetail(req: Request, res: Response, next: NextFunction) {
        try {
            res.json(await internalAdminApplicationsService.getDetail(req.params.id as string));
        } catch (err) {
            next(err);
        }
    },

    async disable(req: Request, res: Response, next: NextFunction) {
        try {
            const application = await internalAdminApplicationsService.setActive(req.params.id as string, false);
            await adminAuditService.logAdminEvent({
                event: "APPLICATION_DISABLED", actorId: req.user!.id,
                targetResourceType: "APPLICATION", targetResourceId: application.id,
                ip: req.ip, userAgent: req.get("User-Agent"),
            });
            res.json({ message: "Application disabled", application });
        } catch (err) {
            next(err);
        }
    },

    async enable(req: Request, res: Response, next: NextFunction) {
        try {
            const application = await internalAdminApplicationsService.setActive(req.params.id as string, true);
            await adminAuditService.logAdminEvent({
                event: "APPLICATION_ENABLED", actorId: req.user!.id,
                targetResourceType: "APPLICATION", targetResourceId: application.id,
                ip: req.ip, userAgent: req.get("User-Agent"),
            });
            res.json({ message: "Application enabled", application });
        } catch (err) {
            next(err);
        }
    },

    async remove(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            await internalAdminApplicationsService.delete(applicationId);
            await adminAuditService.logAdminEvent({
                event: "APPLICATION_DISABLED", outcome: "SUCCESS", actorId: req.user!.id,
                targetResourceType: "APPLICATION", targetResourceId: applicationId,
                metadata: { deleted: true },
                ip: req.ip, userAgent: req.get("User-Agent"),
            });
            res.json({ message: "Application deleted" });
        } catch (err) {
            next(err);
        }
    },

    async listOAuthClients(req: Request, res: Response, next: NextFunction) {
        try {
            const { page = 1, limit = 20 } = req.query;
            res.json(await internalAdminApplicationsService.listOAuthClients({ page: Number(page), limit: Number(limit) }));
        } catch (err) {
            next(err);
        }
    },

    async getOAuthClientDetail(req: Request, res: Response, next: NextFunction) {
        try {
            res.json(await internalAdminApplicationsService.getOAuthClientDetail(req.params.id as string));
        } catch (err) {
            next(err);
        }
    },

    async disableOAuthClient(req: Request, res: Response, next: NextFunction) {
        try {
            const client = await internalAdminApplicationsService.setOAuthClientEnabled(req.params.id as string, false);
            res.json({ message: "OAuth client disabled", client });
        } catch (err) {
            next(err);
        }
    },

    async enableOAuthClient(req: Request, res: Response, next: NextFunction) {
        try {
            const client = await internalAdminApplicationsService.setOAuthClientEnabled(req.params.id as string, true);
            res.json({ message: "OAuth client enabled", client });
        } catch (err) {
            next(err);
        }
    },

    async removeOAuthClient(req: Request, res: Response, next: NextFunction) {
        try {
            const oauthClientId = req.params.id as string;
            await internalAdminApplicationsService.deleteOAuthClient(oauthClientId);
            await adminAuditService.logAdminEvent({
                event: "OAUTH_CLIENT_DELETED", actorId: req.user!.id,
                targetResourceType: "OAUTH_CLIENT", targetResourceId: oauthClientId,
                ip: req.ip, userAgent: req.get("User-Agent"),
            });
            res.json({ message: "OAuth client deleted" });
        } catch (err) {
            next(err);
        }
    },
};
