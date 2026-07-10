import type { Request, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { tokenService } from "../token";
import { auditService } from "../audit/audit.service";
import { webhookService } from "../webhooks/webhooks.service";
import { AppError } from "../middleware/error.middleware";
import { clientRepository } from "./client.repository";

// Which of this application's enabled sign-in methods actually apply to a given user, derived
// from what's already on their account — no separate per-consent tracking of "how they signed
// in" exists, so a user linked to Google shows "google" for every app they use, not just ones
// where they've actually used that button.
function deriveProviders(
    user: { username: string | null; googleId: string | null; githubId: string | null },
    appSignInMethods: string
): string[] {
    const methods = new Set(appSignInMethods.split(" ").filter(Boolean));
    const providers: string[] = [];

    if (methods.has("email")) providers.push("email");
    if (methods.has("username") && user.username) providers.push("username");
    if (methods.has("google") && user.googleId) providers.push("google");
    if (methods.has("github") && user.githubId) providers.push("github");

    return providers;
}

export const clientUsersController = {

    // Every end user who has ever consented to this application, active or suspended —
    // developers need to see suspended users too so they can unsuspend or delete them.
    async list(req: Request, res: Response, next: NextFunction) {

        try {

            const oauthClientId = req.params.id as string;

            const client = await clientRepository.findByClientId(oauthClientId);
            if (!client) {
                throw new AppError(404, "client_not_found", "Client not found");
            }

            const consents = await prisma.userConsent.findMany({
                where: { oauthClientId },
                include: {
                    user: {
                        select: {
                            id: true, email: true, username: true, givenName: true, familyName: true,
                            picture: true, googleId: true, githubId: true, mfaEnabled: true,
                        },
                    },
                },
                orderBy: { createdAt: "desc" },
            });

            // Last sign-in per user, derived from the most recent TOKEN_ISSUED event for this
            // client — logs are already ordered desc, so the first hit per actor is the latest.
            const lastSignInByUser = new Map<string, Date>();
            if (consents.length > 0) {
                const signInLogs = await prisma.auditLog.findMany({
                    where: {
                        oauthClientId,
                        action: "TOKEN_ISSUED",
                        actorId: { in: consents.map((c) => c.userId) },
                    },
                    orderBy: { createdAt: "desc" },
                    select: { actorId: true, createdAt: true },
                });
                for (const log of signInLogs) {
                    if (log.actorId && !lastSignInByUser.has(log.actorId)) {
                        lastSignInByUser.set(log.actorId, log.createdAt);
                    }
                }
            }

            res.json({
                appConfig: {
                    mfaEnabled: client.mfaEnabled,
                    // Passkeys aren't implemented anywhere in the platform yet — always false,
                    // reserved for when that feature exists.
                    passkeySupported: false,
                },
                users: consents.map((c) => ({
                    consentId: c.id,
                    userId: c.userId,
                    name: [c.user.givenName, c.user.familyName].filter(Boolean).join(" ") || c.user.username || c.user.email,
                    email: c.user.email,
                    username: c.user.username,
                    status: c.isActive ? "active" : "suspended",
                    providers: deriveProviders(c.user, client.signInMethods),
                    mfaEnabled: client.mfaEnabled ? c.user.mfaEnabled : null,
                    passkeyEnabled: null,
                    lastSignInAt: lastSignInByUser.get(c.userId) ?? null,
                    createdAt: c.createdAt,
                    scopes: c.scopes,
                    expiresAt: c.expiresAt,
                })),
            });
        } catch (err) {
            next(err);
        }
    },

    // Suspend one user's access to this application — deactivates their consent
    // and kills any tokens they're currently holding for it, same as the user
    // revoking it themselves from their own account settings. Reversible via unsuspend.
    async suspend(req: Request, res: Response, next: NextFunction) {

        try {

            const oauthClientId = req.params.id as string;
            const { userId } = req.params;

            const consent = await prisma.userConsent.findUnique({
                where: { userId_oauthClientId: { userId: userId as string, oauthClientId } },
            });

            if (!consent || !consent.isActive) {
                throw new AppError(404, "not_found", "No active consent found for this user");
            }

            await prisma.userConsent.update({
                where: { id: consent.id },
                data: { isActive: false },
            });

            await tokenService.revokeAllUserTokensForClient(userId as string, oauthClientId);

            await auditService.logConsentSuspended(req.user!.id, userId as string, oauthClientId, req.ip, req.get("User-Agent"));
            webhookService.deliverEventForClient("consent.suspended", oauthClientId, { clientId: oauthClientId, userId });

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

            const oauthClientId = req.params.id as string;
            const { userId } = req.params;

            const consent = await prisma.userConsent.findUnique({
                where: { userId_oauthClientId: { userId: userId as string, oauthClientId } },
            });

            if (!consent || consent.isActive) {
                throw new AppError(404, "not_found", "No suspended consent found for this user");
            }

            await prisma.userConsent.update({
                where: { id: consent.id },
                data: { isActive: true },
            });

            await auditService.logConsentUnsuspended(req.user!.id, userId as string, oauthClientId, req.ip, req.get("User-Agent"));
            webhookService.deliverEventForClient("consent.unsuspended", oauthClientId, { clientId: oauthClientId, userId });

            res.json({ message: "Access restored" });
        } catch (err) {
            next(err);
        }
    },

    // Permanently remove this user's consent record for the application (unlike suspend,
    // this can't be undone — a future authorization creates a brand new consent row).
    async remove(req: Request, res: Response, next: NextFunction) {

        try {

            const oauthClientId = req.params.id as string;
            const { userId } = req.params;

            const consent = await prisma.userConsent.findUnique({
                where: { userId_oauthClientId: { userId: userId as string, oauthClientId } },
            });

            if (!consent) {
                throw new AppError(404, "not_found", "No consent found for this user");
            }

            await tokenService.revokeAllUserTokensForClient(userId as string, oauthClientId);
            await prisma.userConsent.delete({ where: { id: consent.id } });

            await auditService.logConsentDeleted(req.user!.id, userId as string, oauthClientId, req.ip, req.get("User-Agent"));
            webhookService.deliverEventForClient("consent.deleted", oauthClientId, { clientId: oauthClientId, userId });

            res.json({ message: "Access removed" });
        } catch (err) {
            next(err);
        }
    },
};
