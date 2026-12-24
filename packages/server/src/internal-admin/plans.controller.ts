import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { internalAdminPlansService } from "./plans.service.js";
import { adminAuditService } from "../admin-rbac/admin-audit.service.js";
import { AppError } from "../middleware/error.middleware.js";

const updatePlanSchema = z.object({
    priceMonthly: z.number().int().nullable().optional(),
    priceAnnual: z.number().int().nullable().optional(),
    features: z.record(z.string(), z.string()).optional(),
});

export const internalAdminPlansController = {
    async list(req: Request, res: Response, next: NextFunction) {
        try {
            res.json(await internalAdminPlansService.list());
        } catch (err) {
            next(err);
        }
    },

    async update(req: Request, res: Response, next: NextFunction) {
        try {
            const body = updatePlanSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const planId = req.params.id as string;
            const plan = await internalAdminPlansService.update(planId, body.data);

            await adminAuditService.logAdminEvent({
                event: "PLAN_UPDATED",
                actorId: req.user!.id,
                targetResourceType: "PLAN",
                targetResourceId: planId,
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });

            res.json(plan);
        } catch (err) {
            next(err);
        }
    },
};
