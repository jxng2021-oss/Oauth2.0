import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { AppError } from "../middleware/error.middleware.js";
import { auditService } from "../audit/audit.service.js";
import { permissionRepository } from "./permission.repository.js";
import { permissionService } from "./permission.service.js";

const createSchema = z.object({
    key: z.string().min(3).max(100),
    description: z.string().max(500).optional(),
});

const updateSchema = z.object({
    description: z.string().max(500).optional(),
});

export const permissionController = {
    async list(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const page = Math.max(1, Number(req.query.page) || 1);
            const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
            const search = typeof req.query.search === "string" ? req.query.search : undefined;
            const resource = typeof req.query.resource === "string" ? req.query.resource : undefined;

            const { permissions, total } = await permissionRepository.findMany({
                applicationId,
                search,
                resource,
                page,
                limit,
            });

            res.json({
                permissions: permissions.map((p) => ({
                    id: p.id,
                    key: p.key,
                    resource: p.resource,
                    action: p.action,
                    description: p.description,
                    roleCount: p._count.roles,
                    createdAt: p.createdAt,
                    updatedAt: p.updatedAt,
                })),
                pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
            });
        } catch (err) {
            next(err);
        }
    },

    async create(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const data = createSchema.parse(req.body);

            const permission = await permissionService.create(applicationId, data);

            await auditService.logIdentityEvent(
                req.user!.id,
                "PERMISSION_CREATED",
                applicationId,
                "PERMISSION",
                permission.id,
                { key: permission.key },
                req.ip,
                req.get("User-Agent")
            );

            res.status(201).json({ permission });
        } catch (err) {
            next(err);
        }
    },

    async getOne(req: Request, res: Response, next: NextFunction) {
        try {
            const { permissionId } = req.params;
            const permission = await permissionRepository.findById(permissionId as string);
            if (!permission || permission.applicationId !== req.params.id) {
                throw new AppError(404, "permission_not_found", "Permission not found");
            }

            const roles = await permissionRepository.findRolesUsing(permission.id);

            res.json({ permission: { ...permission, roles } });
        } catch (err) {
            next(err);
        }
    },

    async update(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const { permissionId } = req.params;
            const data = updateSchema.parse(req.body);

            const existing = await permissionRepository.findById(permissionId as string);
            if (!existing || existing.applicationId !== applicationId) {
                throw new AppError(404, "permission_not_found", "Permission not found");
            }

            const permission = await permissionService.update(permissionId as string, data);

            await auditService.logIdentityEvent(
                req.user!.id,
                "PERMISSION_UPDATED",
                applicationId,
                "PERMISSION",
                permission.id,
                { changes: data },
                req.ip,
                req.get("User-Agent")
            );

            res.json({ permission });
        } catch (err) {
            next(err);
        }
    },

    async remove(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const { permissionId } = req.params;

            const existing = await permissionRepository.findById(permissionId as string);
            if (!existing || existing.applicationId !== applicationId) {
                throw new AppError(404, "permission_not_found", "Permission not found");
            }

            await permissionService.delete(permissionId as string);

            await auditService.logIdentityEvent(
                req.user!.id,
                "PERMISSION_DELETED",
                applicationId,
                "PERMISSION",
                permissionId as string,
                { key: existing.key },
                req.ip,
                req.get("User-Agent")
            );

            res.json({ message: "Permission deleted" });
        } catch (err) {
            next(err);
        }
    },
};
