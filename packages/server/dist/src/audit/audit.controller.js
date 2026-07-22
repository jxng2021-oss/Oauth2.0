import { auditRepository } from "./audit.repository.js";
export const auditController = {
    async getMyLog(req, res, next) {
        try {
            const { limit, offset, action, status, category, severity, resourceType, correlationId, from, to, search, clientId, applicationId } = req.query;
            const logs = await auditRepository.findMany(req.user.id, {
                clientId: clientId,
                applicationId: applicationId,
                action: action,
                status: status,
                category: category,
                severity: severity,
                resourceType: resourceType,
                correlationId: correlationId,
                from: from ? new Date(from) : undefined,
                to: to ? new Date(to) : undefined,
                limit: limit ? parseInt(limit) : 50,
                offset: offset ? parseInt(offset) : 0,
                search: search,
            }, req.workspaceId);
            res.json(logs);
        }
        catch (err) {
            next(err);
        }
    },
    async getUsageSummary(req, res, next) {
        try {
            const clientId = typeof req.query.clientId === "string" ? req.query.clientId : undefined;
            const applicationId = typeof req.query.applicationId === "string" ? req.query.applicationId : undefined;
            const summary = await auditRepository.getUsageSummary(req.user.id, req.workspaceId, clientId, applicationId);
            res.json(summary);
        }
        catch (err) {
            next(err);
        }
    },
    async getMyClientEvents(req, res, next) {
        try {
            const result = await auditRepository.getClientEvents(req.user.id, req.params.clientId);
            if (!result) {
                res.status(404).json({ error: "client_not_found" });
                return;
            }
            res.json(result);
        }
        catch (err) {
            next(err);
        }
    },
};
