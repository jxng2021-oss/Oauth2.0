import type { Request, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma.js";
import { sessionService } from "../session/session.service.js";
import { adminAuditService } from "../admin-rbac/admin-audit.service.js";

export const internalAdminSessionsController = {
    async list(req: Request, res: Response, next: NextFunction) {
        try {
            const page = Number(req.query.page ?? 1);
            const limit = Number(req.query.limit ?? 50);

            const [sessions, total] = await Promise.all([
                prisma.userSession.findMany({
                    where: { revokedAt: null, expiresAt: { gt: new Date() } },
                    skip: (page - 1) * limit,
                    take: limit,
                    orderBy: { lastActiveAt: "desc" },
                    include: { user: { select: { id: true, email: true } } },
                }),
                prisma.userSession.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } }),
            ]);

            res.json({ sessions, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
        } catch (err) {
            next(err);
        }
    },

    async revoke(req: Request, res: Response, next: NextFunction) {
        try {
            const sessionId = req.params.id as string;
            const session = await prisma.userSession.findUniqueOrThrow({ where: { id: sessionId } });

            await sessionService.revokeSessionByToken(session.sessionToken);

            await adminAuditService.logAdminEvent({
                event: "SESSIONS_REVOKED",
                actorId: req.user!.id,
                targetUserId: session.userId,
                targetResourceType: "SESSION",
                targetResourceId: sessionId,
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });

            res.json({ message: "Session revoked" });
        } catch (err) {
            next(err);
        }
    },
};
