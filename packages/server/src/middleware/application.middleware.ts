import type { Request, Response, NextFunction } from "express";
import { AppError } from "./error.middleware.js";
import { applicationRepository } from "../applications/application.repository.js";

/** Every application-scoped route (general config, OAuth clients list, users, the aggregate
 * sessions/signing-keys/api-keys/webhooks/audit views) is nested under /applications/:id/... —
 * this validates the :id param refers to a real application the requester owns (or is an
 * admin), and stashes it on req.application for downstream handlers. Mirrors requireClient's
 * shape for OAuthClient-scoped routes (middleware/client.middleware.ts). */
export const requireApplication = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const applicationId = req.params.id as string | undefined;

        if (!applicationId) {
            throw new AppError(400, "missing_application", "Application id is required");
        }

        const application = await applicationRepository.findById(applicationId);

        // The "system" application is AuthCore's own internal identity (signs dashboard-login
        // tokens), not a developer-registered application — none of these console-facing
        // routes should ever be reachable for it.
        if (!application || application.name === "system") {
            throw new AppError(404, "application_not_found", "Application not found");
        }

        const isOwner = application.ownerId === req.user!.id;
        const isAdmin = req.user!.role === "ADMIN";

        if (!isOwner && !isAdmin) {
            throw new AppError(403, "forbidden", "Access denied");
        }

        req.application = { id: application.id, ownerId: application.ownerId, workspaceId: application.workspaceId };
        next();
    } catch (err) {
        next(err);
    }
};
