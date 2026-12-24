import type { Request, Response, NextFunction } from "express";
import { clientService, validateScopes, validateRedirectUris } from "./client.service.js";
import { clientRepository } from "./client.repository.js";
import { AppError } from "../middleware/error.middleware.js";
import { auditService } from "../audit/audit.service.js";
import { webhookService } from "../webhooks/webhooks.service.js";
import { permissionService } from "../admin-rbac/permission.service.js";
import { tokenService } from "../token/index.js";
import { z } from "zod";

// refreshRotationEnabled is deliberately NOT in this self-service schema (Finding OAUTH-03,
// Ticket SEC-040) — disabling refresh-token reuse detection for a client is now an
// internal-admin-only action (see internalAdminApplicationsController.setOAuthClientRefreshRotation),
// requiring a justification and a distinct audit trail, closing the previously unaudited
// self-service escalation path any client owner had.
const updateClientSchema = z.object({
    name: z.string().min(1).max(100).optional(),
    allowedScopes: z.string().optional(),
    redirectUris: z.array(z.string()).optional(),
    enabled: z.boolean().optional(),
    accessTokenLifetimeSeconds: z.number().int().positive().nullable().optional(),
    refreshTokenLifetimeSeconds: z.number().int().positive().nullable().optional(),
});

export const clientController = {
    // Get a single OAuth client
    async getOne(req: Request, res: Response, next: NextFunction) {
        try {
            const clientId = req.params.id as string;

            const client = await clientRepository.findByClientId(clientId);

            if (!client) {
                throw new AppError(404, "client_not_found", "Client not found");
            }

            const isOwner = client.application.ownerId === req.user!.id;
            const isAdmin = isOwner || (await permissionService.isInternalAdmin(req.user!.id));

            if (!isOwner && !isAdmin) {
                throw new AppError(403, "forbidden", "Access denied");
            }

            res.json(clientService.sanitize(client));
        } catch (err) {
            next(err);
        }
    },

    // Update an OAuth client — client-owned fields only (name/scopes/redirectUris/token
    // settings) plus the enabled/disabled toggle. Platform and clientType are immutable
    // once created.
    async update(req: Request, res: Response, next: NextFunction) {
        try {
            const clientId = req.params.id as string;

            const client = await clientRepository.findByClientId(clientId);

            if (!client) {
                throw new AppError(404, "invalid_client_id", "Invalid client ID");
            }

            const body = updateClientSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const isOwner = await clientRepository.isOwner(clientId, req.user!.id);

            if (!isOwner) {
                throw new AppError(403, "forbidden", "You do not own this client");
            }

            if (body.data.allowedScopes !== undefined) validateScopes(body.data.allowedScopes);
            if (body.data.redirectUris !== undefined) validateRedirectUris(body.data.redirectUris);

            // Finding SESSION-03 / Ticket SEC-048 — disabling a client here (the only path a
            // developer has to do so — there is no dedicated disable action for OAuth clients
            // the way applications/application.controller.ts::deactivate is for Applications)
            // previously only flipped enabled:false, with no revocation of already-issued
            // credentials. Detected as a true->false transition so this never fires on an
            // ordinary update (e.g. a name change) that happens to include enabled:true, or on a
            // client that was already disabled.
            const wasEnabled = client.enabled;

            const updated = await clientRepository.update(clientId, body.data);

            let revoked: { accessTokensBlacklisted: number; refreshTokensRevoked: number } | undefined;

            if (wasEnabled && body.data.enabled === false) {
                revoked = await tokenService.revokeAllTokensForClient(clientId);
            }

            await auditService.logApplicationUpdated(
                req.user!.id,
                updated.applicationId,
                req.ip,
                req.get("User-Agent"),
                revoked ? { revoked } : undefined
            );
            webhookService.deliverEventForClient("application.updated", clientId, { clientId, name: updated.name });
            res.json({ ...clientService.sanitize(updated), ...(revoked ? { revoked } : {}) });
        } catch (err) {
            next(err);
        }
    },

    // Rotate secret
    async rotateSecret(req: Request, res: Response, next: NextFunction) {
        try {
            const clientId = req.params.id as string;

            const clientExists = await clientRepository.findByClientId(clientId);

            if (!clientExists) {
                throw new AppError(404, "client_not_found", "Client not found");
            }

            const { rawSecret, client } = await clientService.rotateSecret(clientId, req.user!.id);

            await auditService.logOAuthClientSecretRotated(req.user!.id, clientId, req.ip, req.get("User-Agent"));

            res.json({
                message: "Client secret rotated successfully",
                clientSecret: rawSecret, // Only shown once!
                client: clientService.sanitize(client),
            });
        } catch (err) {
            next(err);
        }
    },

    // Immediately and permanently delete one OAuth client — no retention window at this
    // level (that's Application-only). Disabling first (via update's `enabled: false`) is
    // recommended but not required.
    async deleteOne(req: Request, res: Response, next: NextFunction) {
        try {
            const clientId = req.params.id as string;

            const client = await clientRepository.findByClientId(clientId);

            if (!client) {
                throw new AppError(404, "client_not_found", "Client not found");
            }

            const isOwner = await clientRepository.isOwner(clientId, req.user!.id);
            const isAdmin = isOwner || (await permissionService.isInternalAdmin(req.user!.id));

            if (!isOwner && !isAdmin) {
                throw new AppError(403, "forbidden", "Access denied");
            }

            await auditService.logApplicationDeleted(req.user!.id, client.applicationId, req.ip, req.get("User-Agent"));
            await clientRepository.deleteOne(clientId);

            res.json({ message: "OAuth client deleted" });
        } catch (err) {
            next(err);
        }
    },

    // Admin: list all OAuth clients
    async listAll(req: Request, res: Response, next: NextFunction) {
        try {
            const clients = await clientRepository.findAll();
            res.json(clients.map(clientService.sanitize));
        } catch (err) {
            next(err);
        }
    },
};
