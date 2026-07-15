import type { Request, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma.js";
import { keyService } from "../keys/key.service.js";
import { adminAuditService } from "../admin-rbac/admin-audit.service.js";

export const internalAdminSigningKeysController = {

    async list(req: Request, res: Response, next: NextFunction) {
        try {
            const page = Number(req.query.page ?? 1);
            const limit = Number(req.query.limit ?? 50);

            const [keys, total] = await Promise.all([
                prisma.signingKey.findMany({
                    skip: (page - 1) * limit,
                    take: limit,
                    orderBy: { createdAt: "desc" },
                    select: {
                        id: true, kid: true, algorithm: true, isActive: true, activeUntil: true,
                        createdAt: true, rotatedAt: true, expiresAt: true,
                        oauthClient: { select: { id: true, name: true, application: { select: { id: true, name: true } } } },
                    },
                }),
                prisma.signingKey.count(),
            ]);

            res.json({ keys, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
        } catch (err) {
            next(err);
        }
    },

    async rotateOne(req: Request, res: Response, next: NextFunction) {
        try {
            const oauthClientId = req.params.oauthClientId as string;
            const newKey = await keyService.rotateKeys(oauthClientId);

            await adminAuditService.logAdminEvent({
                event: "SIGNING_KEY_ROTATED", actorId: req.user!.id,
                targetResourceType: "OAUTH_CLIENT", targetResourceId: oauthClientId,
                metadata: { kid: newKey.kid },
                ip: req.ip, userAgent: req.get("User-Agent"),
            });

            res.json({ message: "Key rotated", kid: newKey.kid });
        } catch (err) {
            next(err);
        }
    },

    async rotateAll(req: Request, res: Response, next: NextFunction) {
        try {
            const clients = await prisma.signingKey.findMany({ distinct: ["oauthClientId"], select: { oauthClientId: true } });

            const rotated = [];
            for (const { oauthClientId } of clients) {
                const newKey = await keyService.rotateKeys(oauthClientId);
                rotated.push({ oauthClientId, kid: newKey.kid });
                await adminAuditService.logAdminEvent({
                    event: "SIGNING_KEY_ROTATED", actorId: req.user!.id,
                    targetResourceType: "OAUTH_CLIENT", targetResourceId: oauthClientId,
                    metadata: { kid: newKey.kid },
                    ip: req.ip, userAgent: req.get("User-Agent"),
                });
            }

            res.json({ message: "Keys rotated", rotated });
        } catch (err) {
            next(err);
        }
    },
};
