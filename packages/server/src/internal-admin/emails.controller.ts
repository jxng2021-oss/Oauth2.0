import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../middleware/error.middleware.js";
import { emailService } from "../email/email.service.js";
import { adminAuditService } from "../admin-rbac/admin-audit.service.js";

const sendEmailSchema = z.object({
    userId: z.string().min(1),
    subject: z.string().min(1),
    message: z.string().min(1),
});

// There's no dedicated email-delivery-log model in the schema today — this surfaces the
// audit-log entries for actions that are known to send an email, as a best-effort activity
// feed rather than a true delivery log (no open/bounce tracking).
export const internalAdminEmailsController = {
    async listRecent(req: Request, res: Response, next: NextFunction) {
        try {
            const logs = await prisma.auditLog.findMany({
                where: { action: { in: ["PASSWORD_RESET_REQUESTED", "MFA_SETUP"] } },
                take: 100,
                orderBy: { createdAt: "desc" },
                include: { actor: { select: { id: true, email: true } } },
            });
            res.json({ logs });
        } catch (err) {
            next(err);
        }
    },

    async send(req: Request, res: Response, next: NextFunction) {
        try {
            const body = sendEmailSchema.safeParse(req.body);
            if (!body.success) throw new AppError(400, "validation_error", body.error.issues[0].message);

            const user = await prisma.user.findUnique({ where: { id: body.data.userId }, select: { email: true } });
            if (!user) throw new AppError(404, "user_not_found", "User not found");

            await emailService.sendManualAdminEmail(user.email, body.data.subject, body.data.message);

            await adminAuditService.logAdminEvent({
                event: "EMAIL_SENT",
                actorId: req.user!.id,
                targetUserId: body.data.userId,
                metadata: { subject: body.data.subject },
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });

            res.json({ message: "Email sent" });
        } catch (err) {
            next(err);
        }
    },
};
