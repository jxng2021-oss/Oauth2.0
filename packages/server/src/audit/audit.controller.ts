import type { Request, Response, NextFunction } from "express";
import { auditRepository } from "./audit.repository";
import type { AuditAction } from "../generated/prisma/enums";

export const auditController = {

    async getLogs(req: Request, res: Response, next: NextFunction) {

        try {

            const { userId, clientId, action, status, from, to, limit, offset } = req.query;

            const logs = await auditRepository.findMany(
                userId as string,
                {
                    clientId: clientId as string | undefined,
                    action: action as AuditAction | undefined,
                    status: status as string | undefined,
                    from: from ? new Date(from as string) : undefined,
                    to: to ? new Date(to as string) : undefined,
                    limit: limit ? parseInt(limit as string) : 50,
                    offset: offset ? parseInt(offset as string) : 0,
                }
            );

            res.json(logs);
        } catch (err) {
            next(err);
        }
    },

    async getToday(req: Request, res: Response, next: NextFunction) {

        try {

            const logs = await auditRepository.findToday();
            res.json(logs);
        } catch (err) {
            next(err);
        }
    },

    async getStats(req: Request, res: Response, next: NextFunction) {

        try {

            const stats = await auditRepository.countByAction();
            res.json(stats);
        } catch (err) {
            next(err);
        }
    },

    async getByUser(req: Request, res: Response, next: NextFunction) {
        
        try {

            const logs = await auditRepository.findMany(
                req.params.userId as string,
                {
                    limit: 100,
                }
            );

            res.json(logs);
        } catch (err) {
            next(err);
        }
    },

    async getByClient(req: Request, res: Response, next: NextFunction) {

        try {

            const logs = await auditRepository.findMany(
                req.params.clientId as string,
                {
                    limit: 100,
                }
            );

            res.json(logs);
        } catch (err) {
            next(err);
        }
    },

    async getMyLog(req: Request, res: Response, next: NextFunction) {

        try {
            const { limit, offset, action, status, from, to } = req.query;
            
            const logs = await auditRepository.findMany(req.user!.id, {
                action: action as AuditAction | undefined,
                status: status as string | undefined,
                from: from ? new Date(from as string) : undefined,
                to: to ? new Date(to as string) : undefined,
                limit: limit ? parseInt(limit as string) : 50,
                offset: offset ? parseInt(offset as string) : 0,
            });
            
            res.json(logs);
        } catch (err) {
            next(err);
        }
    }
}