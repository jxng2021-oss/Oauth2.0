import { auditRepository } from "./audit.repository";
export const auditController = {
    async getLogs(req, res, next) {
        try {
            const { userId, clientId, action, status, category, severity, resourceType, correlationId, from, to, limit, offset } = req.query;
            const logs = await auditRepository.findMany(userId, {
                clientId: clientId,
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
            });
            res.json(logs);
        }
        catch (err) {
            next(err);
        }
    },
    async getToday(req, res, next) {
        try {
            const logs = await auditRepository.findToday();
            res.json(logs);
        }
        catch (err) {
            next(err);
        }
    },
    async getStats(req, res, next) {
        try {
            const stats = await auditRepository.countByAction();
            res.json(stats);
        }
        catch (err) {
            next(err);
        }
    },
    async getByUser(req, res, next) {
        try {
            const logs = await auditRepository.findMany(req.params.userId, {
                limit: 100,
            });
            res.json(logs);
        }
        catch (err) {
            next(err);
        }
    },
    async getByClient(req, res, next) {
        try {
            const logs = await auditRepository.findMany(req.params.clientId, {
                limit: 100,
            });
            res.json(logs);
        }
        catch (err) {
            next(err);
        }
    },
    async getByCorrelationId(req, res, next) {
        try {
            const logs = await auditRepository.findByCorrelationId(req.params.correlationId);
            res.json(logs);
        }
        catch (err) {
            next(err);
        }
    },
    async getMyLog(req, res, next) {
        try {
            const { limit, offset, action, status, category, severity, resourceType, correlationId, from, to, search, clientId } = req.query;
            const logs = await auditRepository.findMany(req.user.id, {
                clientId: clientId,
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
            const summary = await auditRepository.getUsageSummary(req.user.id, req.workspaceId, clientId);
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
