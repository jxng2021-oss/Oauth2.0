import type { Request, Response, NextFunction } from "express";
import { internalAdminApplicationsService } from "./applications.service.js";
import { adminAuditService } from "../admin-rbac/admin-audit.service.js";
import { AppError } from "../middleware/error.middleware.js";
import { tokenService } from "../token/index.js";

export const internalAdminApplicationsController = {
    async list(req: Request, res: Response, next: NextFunction) {
        try {
            const { page = 1, limit = 20, search } = req.query;
            res.json(
                await internalAdminApplicationsService.list({
                    page: Number(page),
                    limit: Number(limit),
                    search: search as string,
                })
            );
        } catch (err) {
            next(err);
        }
    },

    async getDetail(req: Request, res: Response, next: NextFunction) {
        try {
            res.json(await internalAdminApplicationsService.getDetail(req.params.id as string));
        } catch (err) {
            next(err);
        }
    },

    // Finding SESSION-03 / Ticket SEC-047 — unlike the developer-initiated
    // applications/application.controller.ts::deactivate (which already cascades into
    // tokenService.revokeAllTokensForClient per client), this admin-initiated path previously
    // only flipped isActive:false with no revocation at all — every access token (up to 15 min),
    // refresh token (up to 7 days, or indefinitely for non-rotating clients), and outstanding
    // session for this Application kept working exactly as before until its own unrelated
    // natural expiry. Cascading revocation now runs before the audit log call, so the logged
    // counts always reflect what was actually revoked.
    async disable(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;

            const application = await internalAdminApplicationsService.setActive(applicationId, false);
            const revoked = await tokenService.revokeAllTokensForApplication(applicationId);

            await adminAuditService.logAdminEvent({
                event: "APPLICATION_DISABLED",
                actorId: req.user!.id,
                targetResourceType: "APPLICATION",
                targetResourceId: application.id,
                metadata: revoked,
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });
            res.json({ message: "Application disabled", application, revoked });
        } catch (err) {
            next(err);
        }
    },

    async enable(req: Request, res: Response, next: NextFunction) {
        try {
            const application = await internalAdminApplicationsService.setActive(req.params.id as string, true);
            await adminAuditService.logAdminEvent({
                event: "APPLICATION_ENABLED",
                actorId: req.user!.id,
                targetResourceType: "APPLICATION",
                targetResourceId: application.id,
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });
            res.json({ message: "Application enabled", application });
        } catch (err) {
            next(err);
        }
    },

    async remove(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            await internalAdminApplicationsService.delete(applicationId);
            await adminAuditService.logAdminEvent({
                event: "APPLICATION_DISABLED",
                outcome: "SUCCESS",
                actorId: req.user!.id,
                targetResourceType: "APPLICATION",
                targetResourceId: applicationId,
                metadata: { deleted: true },
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });
            res.json({ message: "Application deleted" });
        } catch (err) {
            next(err);
        }
    },

    async listOAuthClients(req: Request, res: Response, next: NextFunction) {
        try {
            const { page = 1, limit = 20 } = req.query;
            res.json(
                await internalAdminApplicationsService.listOAuthClients({ page: Number(page), limit: Number(limit) })
            );
        } catch (err) {
            next(err);
        }
    },

    async getOAuthClientDetail(req: Request, res: Response, next: NextFunction) {
        try {
            res.json(await internalAdminApplicationsService.getOAuthClientDetail(req.params.id as string));
        } catch (err) {
            next(err);
        }
    },

    // Finding SESSION-03 / Ticket SEC-048 — same gap and same fix as disable() above (SEC-047),
    // scoped to a single OAuthClient instead of every client under an Application. Previously
    // only flipped enabled:false with no revocation and no audit log entry at all.
    async disableOAuthClient(req: Request, res: Response, next: NextFunction) {
        try {
            const oauthClientId = req.params.id as string;

            const client = await internalAdminApplicationsService.setOAuthClientEnabled(oauthClientId, false);
            const revoked = await tokenService.revokeAllTokensForClient(oauthClientId);

            await adminAuditService.logAdminEvent({
                event: "OAUTH_CLIENT_DISABLED",
                actorId: req.user!.id,
                targetResourceType: "OAUTH_CLIENT",
                targetResourceId: oauthClientId,
                metadata: revoked,
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });

            res.json({ message: "OAuth client disabled", client, revoked });
        } catch (err) {
            next(err);
        }
    },

    async enableOAuthClient(req: Request, res: Response, next: NextFunction) {
        try {
            const client = await internalAdminApplicationsService.setOAuthClientEnabled(req.params.id as string, true);
            res.json({ message: "OAuth client enabled", client });
        } catch (err) {
            next(err);
        }
    },

    // Finding OAUTH-03 / Ticket SEC-040 — admin-only replacement for the previously self-service,
    // unaudited refreshRotationEnabled flag. A justification is required (not merely optional,
    // unlike signing-keys.controller.ts's revokeOne reason) since this is explicitly meant to add
    // friction and an accountable trail to an action that was too low-friction before; always
    // logged regardless of the direction of the change.
    async setOAuthClientRefreshRotation(req: Request, res: Response, next: NextFunction) {
        try {
            const oauthClientId = req.params.id as string;
            const { refreshRotationEnabled, reason } = req.body ?? {};

            if (typeof refreshRotationEnabled !== "boolean") {
                throw new AppError(400, "validation_error", "refreshRotationEnabled must be a boolean");
            }

            if (typeof reason !== "string" || reason.trim().length === 0) {
                throw new AppError(
                    400,
                    "validation_error",
                    "A reason is required to change refresh-token rotation for a client"
                );
            }

            const client = await internalAdminApplicationsService.setOAuthClientRefreshRotation(
                oauthClientId,
                refreshRotationEnabled
            );

            await adminAuditService.logAdminEvent({
                event: "OAUTH_CLIENT_REFRESH_ROTATION_UPDATED",
                actorId: req.user!.id,
                targetResourceType: "OAUTH_CLIENT",
                targetResourceId: oauthClientId,
                metadata: { refreshRotationEnabled, reason: reason.trim() },
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });

            res.json({ message: "Refresh-token rotation setting updated", client });
        } catch (err) {
            next(err);
        }
    },

    async setOAuthClientPkceRequired(req: Request, res: Response, next: NextFunction) {
        try {
            const oauthClientId = req.params.id as string;
            const { pkceRequired, reason } = req.body ?? {};

            if (typeof pkceRequired !== "boolean") {
                throw new AppError(400, "validation_error", "pkceRequired must be a boolean");
            }

            if (typeof reason !== "string" || reason.trim().length === 0) {
                throw new AppError(
                    400,
                    "validation_error",
                    "A reason is required to change the PKCE requirement for a client"
                );
            }

            const client = await internalAdminApplicationsService.setOAuthClientPkceRequired(
                oauthClientId,
                pkceRequired
            );

            await adminAuditService.logAdminEvent({
                event: "OAUTH_CLIENT_PKCE_REQUIREMENT_UPDATED",
                actorId: req.user!.id,
                targetResourceType: "OAUTH_CLIENT",
                targetResourceId: oauthClientId,
                metadata: { pkceRequired, reason: reason.trim() },
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });

            res.json({ message: "PKCE requirement updated", client });
        } catch (err) {
            next(err);
        }
    },

    async removeOAuthClient(req: Request, res: Response, next: NextFunction) {
        try {
            const oauthClientId = req.params.id as string;
            await internalAdminApplicationsService.deleteOAuthClient(oauthClientId);
            await adminAuditService.logAdminEvent({
                event: "OAUTH_CLIENT_DELETED",
                actorId: req.user!.id,
                targetResourceType: "OAUTH_CLIENT",
                targetResourceId: oauthClientId,
                ip: req.ip,
                userAgent: req.get("User-Agent"),
            });
            res.json({ message: "OAuth client deleted" });
        } catch (err) {
            next(err);
        }
    },
};
