import type { Request, Response, NextFunction } from "express";
import { AppError } from "./error.middleware.js";
import { clientRepository } from "../clients/client.repository.js";
import { permissionService } from "../admin-rbac/permission.service.js";

/** Every per-application route (signing keys, api-keys, webhooks) is nested under
 * /clients/:id/... — this validates the :id param refers to a real client the
 * requester owns (or is an admin), and stashes it on req.client for downstream handlers. */
export const requireClient = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const clientId = req.params.id as string | undefined;

        if (!clientId) {
            throw new AppError(400, "missing_client", "Client id is required");
        }

        const client = await clientRepository.findByClientId(clientId);

        // The "system" client is AuthCore's own internal identity (signs dashboard-login
        // tokens), not a developer-registered application — none of these per-app
        // console-facing routes should ever be reachable for it.
        if (!client || client.application.name === "system") {
            throw new AppError(404, "client_not_found", "Client not found");
        }

        const isOwner = client.application.ownerId === req.user!.id;
        const isAdmin = isOwner || (await permissionService.isInternalAdmin(req.user!.id));

        if (!isOwner && !isAdmin) {
            throw new AppError(403, "forbidden", "Access denied");
        }

        req.client = {
            id: client.id,
            ownerId: client.application.ownerId,
            workspaceId: client.application.workspaceId,
        };
        next();
    } catch (err) {
        next(err);
    }
};
