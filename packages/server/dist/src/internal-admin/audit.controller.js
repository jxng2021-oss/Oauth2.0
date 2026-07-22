import { internalAdminAuditService } from "./audit.service.js";
export const internalAdminAuditController = {
    async listAuditLogs(req, res, next) {
        try {
            const { page = 1, limit = 50 } = req.query;
            res.json(await internalAdminAuditService.listAuditLogs({ page: Number(page), limit: Number(limit) }));
        }
        catch (err) {
            next(err);
        }
    },
    async listSecurityEvents(req, res, next) {
        try {
            const { page = 1, limit = 50 } = req.query;
            res.json(await internalAdminAuditService.listSecurityEvents({ page: Number(page), limit: Number(limit) }));
        }
        catch (err) {
            next(err);
        }
    },
    async listAdminAuditLogs(req, res, next) {
        try {
            const { page = 1, limit = 50 } = req.query;
            res.json(await internalAdminAuditService.listAdminAuditLogs({ page: Number(page), limit: Number(limit) }));
        }
        catch (err) {
            next(err);
        }
    },
};
