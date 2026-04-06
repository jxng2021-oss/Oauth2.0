import { Router } from "express";
import { auditController } from "./audit.controller";
import { authenticate, requireAdmin } from "../middleware/auth.middleware";
import type { Request, Response, NextFunction } from "express";
import { auditRepository } from "./audit.repository";

export const auditRoutes = Router();

auditRoutes.get("/mine", authenticate, async (req: Request, res: Response, next: NextFunction) => {

    try {

        const logs = await auditRepository.findMany({
            userId: req.user!.id,
            limit: 50,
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