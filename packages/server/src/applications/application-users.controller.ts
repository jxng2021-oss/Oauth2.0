import type { Request, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma.js";
import { tokenService } from "../token/index.js";
import { auditService } from "../audit/audit.service.js";
import { webhookService } from "../webhooks/webhooks.service.js";
import { AppError } from "../middleware/error.middleware.js";
import { applicationRepository } from "./application.repository.js";
import { roleRepository } from "../identity/role.repository.js";
import { groupRepository } from "../identity/group.repository.js";
import { identityResolutionService } from "../identity/identity-resolution.service.js";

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

export const applicationUsersController = {
    // Every end user who has ever consented to this application, active or suspended —
    // developers need to see suspended users too so they can unsuspend or delete them.
    // Consent is granted per-Application now, so this is one consent list per app, not one
    // per OAuth client (a user who signed in via the app's Web client shows up here even if
    // they've never touched the iOS client).
    async list(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;

            const application = await applicationRepository.findById(applicationId);
            if (!application) {
                throw new AppError(404, "application_not_found", "Application not found");
            }

            const consents = await prisma.userConsent.findMany({
                where: { applicationId },
                include: {
                    user: {
                        select: {
                            id: true,
                            email: true,
                            username: true,
                            givenName: true,
                            familyName: true,
                            picture: true,
                            googleId: true,
                            githubId: true,
                            mfaEnabled: true,
                        },
                    },
                },
                orderBy: { createdAt: "desc" },
            });

            // Which consented users actually have a passkey enrolled — was previously
            // (incorrectly) reusing each user's TOTP mfaEnabled flag for this column.
            const passkeyUserIds =
                consents.length > 0
                    ? new Set(
                          (
                              await prisma.passkeyCredential.findMany({
                                  where: { userId: { in: consents.map((c) => c.userId) } },
                                  select: { userId: true },
                                  distinct: ["userId"],
                              })
                          ).map((p) => p.userId)
                      )
                    : new Set<string>();

            // Last sign-in per user, derived from the most recent TOKEN_ISSUED event across
            // any of this application's OAuth clients — logs are already ordered desc, so the
            // first hit per actor is the latest.
            const lastSignInByUser = new Map<string, Date>();
            if (consents.length > 0) {
                const signInLogs = await prisma.auditLog.findMany({
                    where: {
                        oauthClient: { applicationId },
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

            // Effective role names per user (direct + group-inherited, deduped) — batched across
            // every consented user in two queries rather than calling identityResolutionService
            // once per row, since this list can be large.
            const rolesByUser = new Map<string, Set<string>>();
            if (consents.length > 0) {
                const userIds = consents.map((c) => c.userId);

                const [directRoleRows, groupMemberships] = await Promise.all([
                    prisma.applicationUserRole.findMany({
                        where: { applicationId, userId: { in: userIds } },
                        select: { userId: true, role: { select: { name: true } } },
                    }),
                    prisma.applicationGroupMember.findMany({
                        where: { userId: { in: userIds }, group: { applicationId } },
                        select: {
                            userId: true,
                            group: { select: { roles: { select: { role: { select: { name: true } } } } } },
                        },
                    }),
                ]);

                const addRole = (userId: string, name: string) => {
                    if (!rolesByUser.has(userId)) rolesByUser.set(userId, new Set());
                    rolesByUser.get(userId)!.add(name);
                };

                for (const row of directRoleRows) addRole(row.userId, row.role.name);
                for (const membership of groupMemberships) {
                    for (const groupRole of membership.group.roles) {
                        addRole(membership.userId, groupRole.role.name);
                    }
                }
            }

            res.json({
                appConfig: {
                    mfaEnabled: application.mfaEnabled,
                    passkeySupported: application.passkeysEnabled,
                },
                users: consents.map((c) => ({
                    consentId: c.id,
                    userId: c.userId,
                    name:
                        [c.user.givenName, c.user.familyName].filter(Boolean).join(" ") ||
                        c.user.username ||
                        c.user.email,
                    email: c.user.email,
                    username: c.user.username,
                    status: c.isActive ? "active" : "suspended",
                    providers: deriveProviders(c.user, application.signInMethods),
                    mfaEnabled: application.mfaEnabled ? c.user.mfaEnabled : null,
                    passkeyEnabled: application.passkeysEnabled ? passkeyUserIds.has(c.userId) : null,
                    roles: Array.from(rolesByUser.get(c.userId) ?? []).sort(),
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

    // Suspend one user's access to this application (all of its OAuth clients) — deactivates
    // their consent and kills any tokens they're currently holding for it. Reversible via
    // unsuspend.
    async suspend(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const { userId } = req.params;

            const consent = await prisma.userConsent.findUnique({
                where: { userId_applicationId: { userId: userId as string, applicationId } },
            });

            if (!consent || !consent.isActive) {
                throw new AppError(404, "not_found", "No active consent found for this user");
            }

            await prisma.userConsent.update({
                where: { id: consent.id },
                data: { isActive: false },
            });

            await tokenService.revokeAllUserTokensForApplication(userId as string, applicationId);

            await auditService.logConsentSuspended(
                req.user!.id,
                userId as string,
                applicationId,
                req.ip,
                req.get("User-Agent")
            );
            webhookService.deliverEventForApplication("consent.suspended", applicationId, { applicationId, userId });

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
            const applicationId = req.params.id as string;
            const { userId } = req.params;

            const consent = await prisma.userConsent.findUnique({
                where: { userId_applicationId: { userId: userId as string, applicationId } },
            });

            if (!consent || consent.isActive) {
                throw new AppError(404, "not_found", "No suspended consent found for this user");
            }

            await prisma.userConsent.update({
                where: { id: consent.id },
                data: { isActive: true },
            });

            await auditService.logConsentUnsuspended(
                req.user!.id,
                userId as string,
                applicationId,
                req.ip,
                req.get("User-Agent")
            );
            webhookService.deliverEventForApplication("consent.unsuspended", applicationId, { applicationId, userId });

            res.json({ message: "Access restored" });
        } catch (err) {
            next(err);
        }
    },

    // Permanently remove this user's consent record for the application (unlike suspend,
    // this can't be undone — a future authorization creates a brand new consent row).
    async remove(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const { userId } = req.params;

            const consent = await prisma.userConsent.findUnique({
                where: { userId_applicationId: { userId: userId as string, applicationId } },
            });

            if (!consent) {
                throw new AppError(404, "not_found", "No consent found for this user");
            }

            await tokenService.revokeAllUserTokensForApplication(userId as string, applicationId);
            await prisma.userConsent.delete({ where: { id: consent.id } });

            await auditService.logConsentDeleted(
                req.user!.id,
                userId as string,
                applicationId,
                req.ip,
                req.get("User-Agent")
            );
            webhookService.deliverEventForApplication("consent.deleted", applicationId, { applicationId, userId });

            res.json({ message: "Access removed" });
        } catch (err) {
            next(err);
        }
    },

    // Per-user detail — profile + direct roles + group memberships + resolved effective access,
    // so a developer can see *why* a user has a given permission at a glance.
    async getOne(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const { userId } = req.params;

            const application = await applicationRepository.findById(applicationId);
            if (!application) {
                throw new AppError(404, "application_not_found", "Application not found");
            }

            const consent = await prisma.userConsent.findUnique({
                where: { userId_applicationId: { userId: userId as string, applicationId } },
                include: {
                    user: {
                        select: {
                            id: true,
                            email: true,
                            username: true,
                            givenName: true,
                            familyName: true,
                            picture: true,
                            googleId: true,
                            githubId: true,
                            mfaEnabled: true,
                        },
                    },
                },
            });

            if (!consent) {
                throw new AppError(404, "not_found", "No consent found for this user");
            }

            const hasPasskey = (await prisma.passkeyCredential.count({ where: { userId: consent.userId } })) > 0;

            const [directRoleRows, groups, effectiveAccess] = await Promise.all([
                prisma.applicationUserRole.findMany({
                    where: { applicationId, userId: consent.userId },
                    include: { role: true },
                }),
                groupRepository.findGroupsForUser(applicationId, consent.userId),
                identityResolutionService.getEffectiveAccess(applicationId, consent.userId),
            ]);

            res.json({
                user: {
                    consentId: consent.id,
                    userId: consent.userId,
                    name:
                        [consent.user.givenName, consent.user.familyName].filter(Boolean).join(" ") ||
                        consent.user.username ||
                        consent.user.email,
                    email: consent.user.email,
                    username: consent.user.username,
                    status: consent.isActive ? "active" : "suspended",
                    providers: deriveProviders(consent.user, application.signInMethods),
                    mfaEnabled: application.mfaEnabled ? consent.user.mfaEnabled : null,
                    passkeyEnabled: application.passkeysEnabled ? hasPasskey : null,
                    createdAt: consent.createdAt,
                    scopes: consent.scopes,
                    expiresAt: consent.expiresAt,
                },
                directRoles: directRoleRows.map((r) => r.role),
                groups,
                effectiveAccess,
            });
        } catch (err) {
            next(err);
        }
    },

    async assignRole(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const { userId, roleId } = req.params;

            const consent = await prisma.userConsent.findUnique({
                where: { userId_applicationId: { userId: userId as string, applicationId } },
            });
            if (!consent) {
                throw new AppError(404, "not_found", "No consent found for this user");
            }

            const role = await roleRepository.findById(roleId as string);
            if (!role || role.applicationId !== applicationId) {
                throw new AppError(404, "role_not_found", "Role not found");
            }

            const existing = await prisma.applicationUserRole.findUnique({
                where: { userId_roleId: { userId: userId as string, roleId: roleId as string } },
            });
            if (existing) {
                throw new AppError(409, "role_already_assigned", "This role is already assigned to the user");
            }

            await prisma.applicationUserRole.create({
                data: { applicationId, userId: userId as string, roleId: roleId as string, assignedBy: req.user!.id },
            });

            await auditService.logIdentityEvent(
                req.user!.id,
                "USER_ROLE_ASSIGNED",
                applicationId,
                "ROLE",
                roleId as string,
                { userId },
                req.ip,
                req.get("User-Agent")
            );

            res.status(201).json({ message: "Role assigned" });
        } catch (err) {
            next(err);
        }
    },

    async removeRole(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const { userId, roleId } = req.params;

            await prisma.applicationUserRole.deleteMany({
                where: { applicationId, userId: userId as string, roleId: roleId as string },
            });

            await auditService.logIdentityEvent(
                req.user!.id,
                "USER_ROLE_REMOVED",
                applicationId,
                "ROLE",
                roleId as string,
                { userId },
                req.ip,
                req.get("User-Agent")
            );

            res.json({ message: "Role removed" });
        } catch (err) {
            next(err);
        }
    },
};
