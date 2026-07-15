import type { Request, Response, NextFunction } from "express";
import { prisma } from "../../lib/prisma.js";
import { scopeService } from "../services/scope.service.js";
import { AppError } from "../../middleware/error.middleware.js";

export const userinfoController = {

    async getUserInfo(req: Request, res: Response, next: NextFunction) {

        try {

            const user = await prisma.user.findUnique({
                where: { id: req.user!.id },
            });

            if (!user) {
                throw new AppError(404, "user_not_found", "User not found");
            }

            const claims = scopeService.buildClaims(user, req.user!.scope);

            res.json(claims);
        } catch (err) {
            next(err);
        }
    }
}