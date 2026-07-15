import type { Request, Response, NextFunction } from "express";
import { AppError } from "./error.middleware.js";
import { workspaceService } from "../workspaces/workspace.service.js";

/** Every workspace-scoped route (clients, api-keys, webhooks, audit logs) requires the
 * frontend to say which workspace it's acting in via this header — set from whatever
 * workspace is currently active in the console. Validates the requester actually owns it. */
export const requireWorkspace = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const workspaceId = req.header("x-workspace-id");

        if (!workspaceId) {
            throw new AppError(400, "missing_workspace", "X-Workspace-Id header is required");
        }

        await workspaceService.requireOwned(workspaceId, req.user!.id);

        req.workspaceId = workspaceId;
        next();
    } catch (err) {
        next(err);
    }
};
