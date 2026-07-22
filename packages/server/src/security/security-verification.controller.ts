import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { AppError } from "../middleware/error.middleware.js";
import { prisma } from "../lib/prisma.js";
import { securityVerificationService } from "./security-verification.service.js";

const actionSchema = z.enum(["mfa_enable", "passkey_register", "passkey_remove"]);

const requestSchema = z.object({ action: actionSchema });
const confirmSchema = z.object({ action: actionSchema, code: z.string().length(6) });

export const securityVerificationController = {

    async request(req: Request, res: Response, next: NextFunction) {
        try {

            const body = requestSchema.safeParse(req.body);
            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { email: true } });
            if (!user) {
                throw new AppError(404, "user_not_found", "User not found");
            }

            await securityVerificationService.requestCode(req.user!.id, user.email, body.data.action);
            res.json({ message: "Verification code sent" });
        } catch (err) {
            next(err);
        }
    },

    async confirm(req: Request, res: Response, next: NextFunction) {
        try {

            const body = confirmSchema.safeParse(req.body);
            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            await securityVerificationService.verifyCode(req.user!.id, body.data.action, body.data.code);
            res.json({ message: "Verified" });
        } catch (err) {
            next(err);
        }
    },
};
