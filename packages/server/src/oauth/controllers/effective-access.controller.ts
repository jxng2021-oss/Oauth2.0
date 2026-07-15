import type { Request, Response, NextFunction } from "express";
import { prisma } from "../../lib/prisma.js";
import { identityResolutionService } from "../../identity/identity-resolution.service.js";
import { AppError } from "../../middleware/error.middleware.js";

export const effectiveAccessController = {

    // Resource-server-facing counterpart to the console's identity-resolution service — lets a
    // third-party backend (via @authcore/sdk's requirePermission/requireRole middleware) ask
    // "what can the bearer of this access token actually do in my application" without needing
    // console credentials. Collapsed down to plain role names + permission keys; internal ids,
    // archive state, and group provenance stay console-only.
    async getEffectiveAccess(req: Request, res: Response, next: NextFunction) {

        try {

            const client = await prisma.oAuthClient.findUnique({
                where: { clientId: req.user!.clientId },
                select: { applicationId: true },
            });

            if (!client) {
                throw new AppError(404, "client_not_found", "OAuth client not found");
            }

            const access = await identityResolutionService.getEffectiveAccess(client.applicationId, req.user!.id);

            res.json({
                roles: access.roles.map((r) => r.name),
                permissions: access.permissions,
            });
        } catch (err) {
            next(err);
        }
    },
};
