import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { workspaceService } from "./workspace.service.js";
import { AppError } from "../middleware/error.middleware.js";

const createWorkspaceSchema = z.object({
    name: z.string().min(1).max(100),
    slug: z.string().min(1).max(50).optional(),
    logoUri: z.string().url().optional(),
    stage: z.enum(["dev", "staging", "prod"]).optional(),
});

const updateWorkspaceSchema = z.object({
    name: z.string().min(1).max(100).optional(),
    logoUri: z.string().url().optional(),
    stage: z.enum(["dev", "staging", "prod"]).optional(),
});

export const workspaceController = {

    async create(req: Request, res: Response, next: NextFunction) {
        try {
            const body = createWorkspaceSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const workspace = await workspaceService.create(req.user!.id, body.data);
            res.status(201).json(workspace);
        } catch (err) {
            next(err);
        }
    },

    async listMine(req: Request, res: Response, next: NextFunction) {
        try {
            const workspaces = await workspaceService.listMine(req.user!.id);
            res.json(workspaces);
        } catch (err) {
            next(err);
        }
    },

    async getOne(req: Request, res: Response, next: NextFunction) {
        try {
            const workspace = await workspaceService.requireOwned(req.params.id as string, req.user!.id);
            res.json(workspace);
        } catch (err) {
            next(err);
        }
    },

    async update(req: Request, res: Response, next: NextFunction) {
        try {
            const body = updateWorkspaceSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const workspace = await workspaceService.update(req.params.id as string, req.user!.id, body.data);
            res.json(workspace);
        } catch (err) {
            next(err);
        }
    },
};
