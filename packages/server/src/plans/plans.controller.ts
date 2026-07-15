import type { Request, Response, NextFunction } from "express";
import { plansService } from "./plans.service.js";

export const plansController = {

    async getAll(req: Request, res: Response, next: NextFunction) {
        try {
            const result = await plansService.getAll();
            res.json(result);
        } catch (err) {
            next(err);
        }
    },
};
