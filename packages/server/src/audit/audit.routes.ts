import { Router } from "express";
import { auditController } from "./audit.controller";
import { authenticate, requireAdmin } from "../middleware/auth.middleware";
import type { Request, Response, NextFunction } from "express";
import { auditRepository } from "./audit.repository";
import { AuditAction } from "@prisma/client";

export const auditRoutes = Router();

auditRoutes.get("/mine", authenticate, async (req: Request, res: Response, next: NextFunction) => {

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
})

// All audit routes are admin only
auditRoutes.use(authenticate, requireAdmin);

auditRoutes.get("/", auditController.getLogs);
auditRoutes.get("/today", auditController.getToday);
auditRoutes.get("/stats", auditController.getStats);
auditRoutes.get("/user/:userId", auditController.getByUser);
auditRoutes.get("/client/:clientId", auditController.getByClient);