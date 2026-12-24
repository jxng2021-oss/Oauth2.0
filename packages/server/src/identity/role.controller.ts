import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { AppError } from "../middleware/error.middleware.js";
import { auditService } from "../audit/audit.service.js";
import { roleRepository } from "./role.repository.js";
import { roleService } from "./role.service.js";

const createSchema = z.object({
    name: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
});

const updateSchema = z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
});

async function loadOwnedRole(applicationId: string, roleId: string) {
    const role = await roleRepository.findById(roleId);
    if (!role || role.applicationId !== applicationId) {
        throw new AppError(404, "role_not_found", "Role not found");
    }
    return role;
}

export const roleController = {
    async list(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const page = Math.max(1, Number(req.query.page) || 1);
            const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
            const search = typeof req.query.search === "string" ? req.query.search : undefined;
            const includeArchived = req.query.includeArchived === "true";

            const { roles, total } = await roleRepository.findMany({
                applicationId,
                search,
                includeArchived,
                page,
                limit,
            });

            res.json({
                roles: roles.map((r) => ({
                    id: r.id,
                    name: r.name,
                    description: r.description,
                    isArchived: r.isArchived,
                    archivedAt: r.archivedAt,
                    permissionCount: r._count.permissions,
                    directUserCount: r._count.userRoles,
                    groupCount: r._count.groupRoles,
                    createdAt: r.createdAt,
                    updatedAt: r.updatedAt,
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

            const role = await roleService.create(applicationId, data);

            await auditService.logIdentityEvent(
                req.user!.id,
                "ROLE_CREATED",
                applicationId,
                "ROLE",
                role.id,
                { name: role.name },
                req.ip,
                req.get("User-Agent")
            );

            res.status(201).json({ role });
        } catch (err) {
            next(err);
        }
    },

    async getOne(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const role = await loadOwnedRole(applicationId, req.params.roleId as string);

            const [permissions, directUserCount, groupCount] = await Promise.all([
                roleRepository.findPermissions(role.id),
                roleRepository.countUserAssignments(role.id),
                roleRepository.countGroupAssignments(role.id),
            ]);

            res.json({ role: { ...role, permissions, directUserCount, groupCount } });
        } catch (err) {
            next(err);
        }
    },

    async update(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const roleId = req.params.roleId as string;
            const data = updateSchema.parse(req.body);

            await loadOwnedRole(applicationId, roleId);
            const role = await roleService.update(roleId, applicationId, data);

            await auditService.logIdentityEvent(
                req.user!.id,
                "ROLE_UPDATED",
                applicationId,
                "ROLE",
                role.id,
                { changes: data },
                req.ip,
                req.get("User-Agent")
            );

            res.json({ role });
        } catch (err) {
            next(err);
        }
    },

    async archive(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const roleId = req.params.roleId as string;

            await loadOwnedRole(applicationId, roleId);
            const role = await roleService.archive(roleId);

            await auditService.logIdentityEvent(
                req.user!.id,
                "ROLE_ARCHIVED",
                applicationId,
                "ROLE",
                role.id,
                undefined,
                req.ip,
                req.get("User-Agent")
            );

            res.json({ role });
        } catch (err) {
            next(err);
        }
    },

    async unarchive(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const roleId = req.params.roleId as string;

            await loadOwnedRole(applicationId, roleId);
            const role = await roleService.unarchive(roleId);

            await auditService.logIdentityEvent(
                req.user!.id,
                "ROLE_UNARCHIVED",
                applicationId,
                "ROLE",
                role.id,
                undefined,
                req.ip,
                req.get("User-Agent")
            );

            res.json({ role });
        } catch (err) {
            next(err);
        }
    },

    async remove(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const roleId = req.params.roleId as string;

            const role = await loadOwnedRole(applicationId, roleId);
            await roleService.delete(roleId);

            await auditService.logIdentityEvent(
                req.user!.id,
                "ROLE_DELETED",
                applicationId,
                "ROLE",
                roleId,
                { name: role.name },
                req.ip,
                req.get("User-Agent")
            );

            res.json({ message: "Role deleted" });
        } catch (err) {
            next(err);
        }
    },

    async attachPermission(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const roleId = req.params.roleId as string;
            const permissionId = req.params.permissionId as string;

            await loadOwnedRole(applicationId, roleId);
            await roleService.attachPermission(roleId, applicationId, permissionId);

            await auditService.logIdentityEvent(
                req.user!.id,
                "ROLE_PERMISSION_ASSIGNED",
                applicationId,
                "ROLE",
                roleId,
                { permissionId },
                req.ip,
                req.get("User-Agent")
            );

            res.status(201).json({ message: "Permission attached" });
        } catch (err) {
            next(err);
        }
    },

    async detachPermission(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const roleId = req.params.roleId as string;
            const permissionId = req.params.permissionId as string;

            await loadOwnedRole(applicationId, roleId);
            await roleService.detachPermission(roleId, applicationId, permissionId);

            await auditService.logIdentityEvent(
                req.user!.id,
                "ROLE_PERMISSION_REMOVED",
                applicationId,
                "ROLE",
                roleId,
                { permissionId },
                req.ip,
                req.get("User-Agent")
            );

            res.json({ message: "Permission removed" });
        } catch (err) {
            next(err);
        }
    },
};
