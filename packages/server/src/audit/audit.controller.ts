import type { Request, Response, NextFunction } from "express";
import { auditRepository } from "./audit.repository.js";
import type {
    AuditAction,
    AuditCategory,
    AuditSeverity,
    AuditStatus,
    AuditResourceType,
} from "../generated/prisma/enums.js";

export const auditController = {
    async getMyLog(req: Request, res: Response, next: NextFunction) {
        try {
            const {
                limit,
                offset,
                action,
                status,
                category,
                severity,
                resourceType,
                correlationId,
                from,
                to,
                search,
                clientId,
                applicationId,
            } = req.query;

            const logs = await auditRepository.findMany(
                req.user!.id,
                {
                    clientId: clientId as string | undefined,
                    applicationId: applicationId as string | undefined,
                    action: action as AuditAction | undefined,
                    status: status as AuditStatus | undefined,
                    category: category as AuditCategory | undefined,
                    severity: severity as AuditSeverity | undefined,
                    resourceType: resourceType as AuditResourceType | undefined,
                    correlationId: correlationId as string | undefined,
                    from: from ? new Date(from as string) : undefined,
                    to: to ? new Date(to as string) : undefined,
                    limit: limit ? parseInt(limit as string) : 50,
                    offset: offset ? parseInt(offset as string) : 0,
                    search: search as string | undefined,
                },
                req.workspaceId
            );

            res.json(logs);
        } catch (err) {
            next(err);
        }
    },

    async getUsageSummary(req: Request, res: Response, next: NextFunction) {
        try {
            const clientId = typeof req.query.clientId === "string" ? req.query.clientId : undefined;
            const applicationId = typeof req.query.applicationId === "string" ? req.query.applicationId : undefined;
            const summary = await auditRepository.getUsageSummary(
                req.user!.id,
                req.workspaceId,
                clientId,
                applicationId
            );
            res.json(summary);
        } catch (err) {
            next(err);
        }
    },

    async getMyClientEvents(req: Request, res: Response, next: NextFunction) {
        try {
            const result = await auditRepository.getClientEvents(req.user!.id, req.params.clientId as string);

            if (!result) {
                res.status(404).json({ error: "client_not_found" });
                return;
            }

            res.json(result);
        } catch (err) {
            next(err);
        }
    },
};
