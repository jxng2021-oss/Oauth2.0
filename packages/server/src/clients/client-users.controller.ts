import type { Request, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { tokenService } from "../token";
import { auditService } from "../audit/audit.service";
import { webhookService } from "../webhooks/webhooks.service";
import { AppError } from "../middleware/error.middleware";

export const clientUsersController = {

    // Every end user who has ever consented to this application, active or suspended —
    // developers need to see suspended users too so they can unsuspend or delete them.
    async list(req: Request, res: Response, next: NextFunction) {

        try {

            const clientId = req.params.id as string;

            const consents = await prisma.userConsent.findMany({
                where: { clientId },
                include: {
                    user: {
                        select: { id: true, email: true, username: true, givenName: true, familyName: true, picture: true },
                    },
                },
                orderBy: { createdAt: "desc" },
            });

            res.json(consents.map((c) => ({
                consentId: c.id,
                scopes: c.scopes,
                grantedAt: c.createdAt,
                expiresAt: c.expiresAt,
                status: c.isActive ? "active" : "suspended",
                user: c.user,
            })));
        } catch (err) {
            next(err);
        }
    },

    // Suspend one user's access to this application — deactivates their consent
    // and kills any tokens they're currently holding for it, same as the user
    // revoking it themselves from their own account settings. Reversible via unsuspend.
    async suspend(req: Request, res: Response, next: NextFunction) {

        try {

            const clientId = req.params.id as string;
            const { userId } = req.params;

            const consent = await prisma.userConsent.findUnique({
                where: { userId_clientId: { userId: userId as string, clientId } },
            });

            if (!consent || !consent.isActive) {
                throw new AppError(404, "not_found", "No active consent found for this user");
            }

            await prisma.userConsent.update({
                where: { id: consent.id },
                data: { isActive: false },
            });

            await tokenService.revokeAllUserTokensForClient(userId as string, clientId);

            await auditService.logConsentSuspended(req.user!.id, userId as string, clientId, req.ip, req.get("User-Agent"));
            webhookService.deliverEventForClient("consent.suspended", clientId, { clientId, userId });

            res.json({ message: "Access suspended" });
        } catch (err) {
            next(err);
        }
    },

    // Restore a previously suspended user's access. Tokens revoked at suspension time stay
    // revoked (they were already invalidated) — the user will need to re-authorize or sign
    // in again to get fresh ones, they just aren't blocked from doing so anymore.
    async unsuspend(req: Request, res: Response, next: NextFunction) {

        try {

            const clientId = req.params.id as string;
            const { userId } = req.params;

            const consent = await prisma.userConsent.findUnique({
                where: { userId_clientId: { userId: userId as string, clientId } },
            });

            if (!consent || consent.isActive) {
                throw new AppError(404, "not_found", "No suspended consent found for this user");
            }

            await prisma.userConsent.update({
                where: { id: consent.id },
                data: { isActive: true },
            });

            await auditService.logConsentUnsuspended(req.user!.id, userId as string, clientId, req.ip, req.get("User-Agent"));
            webhookService.deliverEventForClient("consent.unsuspended", clientId, { clientId, userId });

            res.json({ message: "Access restored" });
        } catch (err) {
            next(err);
        }
    },

    // Permanently remove this user's consent record for the application (unlike suspend,
    // this can't be undone — a future authorization creates a brand new consent row).
    async remove(req: Request, res: Response, next: NextFunction) {

        try {

            const clientId = req.params.id as string;
            const { userId } = req.params;

            const consent = await prisma.userConsent.findUnique({
                where: { userId_clientId: { userId: userId as string, clientId } },
            });

            if (!consent) {
                throw new AppError(404, "not_found", "No consent found for this user");
            }

            await tokenService.revokeAllUserTokensForClient(userId as string, clientId);
            await prisma.userConsent.delete({ where: { id: consent.id } });

            await auditService.logConsentDeleted(req.user!.id, userId as string, clientId, req.ip, req.get("User-Agent"));
            webhookService.deliverEventForClient("consent.deleted", clientId, { clientId, userId });

            res.json({ message: "Access removed" });
        } catch (err) {
            next(err);
        }
    },
};
