import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { AppError } from "../middleware/error.middleware.js";
import { auditService } from "../audit/audit.service.js";
import { groupRepository } from "./group.repository.js";
import { groupService } from "./group.service.js";

const createSchema = z.object({
    name: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
});

const updateSchema = z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
});

async function loadOwnedGroup(applicationId: string, groupId: string) {
    const group = await groupRepository.findById(groupId);
    if (!group || group.applicationId !== applicationId) {
        throw new AppError(404, "group_not_found", "Group not found");
    }
    return group;
}

export const groupController = {
    async list(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const page = Math.max(1, Number(req.query.page) || 1);
            const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
            const search = typeof req.query.search === "string" ? req.query.search : undefined;
            const includeArchived = req.query.includeArchived === "true";

            const { groups, total } = await groupRepository.findMany({
                applicationId,
                search,
                includeArchived,
                page,
                limit,
            });

            res.json({
                groups: groups.map((g) => ({
                    id: g.id,
                    name: g.name,
                    description: g.description,
                    isArchived: g.isArchived,
                    archivedAt: g.archivedAt,
                    memberCount: g._count.members,
                    roleCount: g._count.roles,
                    createdAt: g.createdAt,
                    updatedAt: g.updatedAt,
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

            const group = await groupService.create(applicationId, data);

            await auditService.logIdentityEvent(
                req.user!.id,
                "GROUP_CREATED",
                applicationId,
                "GROUP",
                group.id,
                { name: group.name },
                req.ip,
                req.get("User-Agent")
            );

            res.status(201).json({ group });
        } catch (err) {
            next(err);
        }
    },

    async getOne(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const group = await loadOwnedGroup(applicationId, req.params.groupId as string);

            const [members, roles] = await Promise.all([
                groupRepository.findMembers(group.id),
                groupRepository.findRoles(group.id),
            ]);

            res.json({ group: { ...group, members, roles } });
        } catch (err) {
            next(err);
        }
    },

    async update(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const groupId = req.params.groupId as string;
            const data = updateSchema.parse(req.body);

            await loadOwnedGroup(applicationId, groupId);
            const group = await groupService.update(groupId, applicationId, data);

            await auditService.logIdentityEvent(
                req.user!.id,
                "GROUP_UPDATED",
                applicationId,
                "GROUP",
                group.id,
                { changes: data },
                req.ip,
                req.get("User-Agent")
            );

            res.json({ group });
        } catch (err) {
            next(err);
        }
    },

    async archive(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const groupId = req.params.groupId as string;

            await loadOwnedGroup(applicationId, groupId);
            const group = await groupService.archive(groupId);

            await auditService.logIdentityEvent(
                req.user!.id,
                "GROUP_ARCHIVED",
                applicationId,
                "GROUP",
                group.id,
                undefined,
                req.ip,
                req.get("User-Agent")
            );

            res.json({ group });
        } catch (err) {
            next(err);
        }
    },

    async unarchive(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const groupId = req.params.groupId as string;

            await loadOwnedGroup(applicationId, groupId);
            const group = await groupService.unarchive(groupId);

            await auditService.logIdentityEvent(
                req.user!.id,
                "GROUP_UNARCHIVED",
                applicationId,
                "GROUP",
                group.id,
                undefined,
                req.ip,
                req.get("User-Agent")
            );

            res.json({ group });
        } catch (err) {
            next(err);
        }
    },

    async remove(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const groupId = req.params.groupId as string;

            const group = await loadOwnedGroup(applicationId, groupId);
            await groupService.delete(groupId);

            await auditService.logIdentityEvent(
                req.user!.id,
                "GROUP_DELETED",
                applicationId,
                "GROUP",
                groupId,
                { name: group.name },
                req.ip,
                req.get("User-Agent")
            );

            res.json({ message: "Group deleted" });
        } catch (err) {
            next(err);
        }
    },

    async addMember(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const groupId = req.params.groupId as string;
            const userId = req.params.userId as string;

            await loadOwnedGroup(applicationId, groupId);
            await groupService.addMember(groupId, applicationId, userId, req.user!.id);

            await auditService.logIdentityEvent(
                req.user!.id,
                "GROUP_MEMBER_ADDED",
                applicationId,
                "GROUP",
                groupId,
                { userId },
                req.ip,
                req.get("User-Agent")
            );

            res.status(201).json({ message: "Member added" });
        } catch (err) {
            next(err);
        }
    },

    async removeMember(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const groupId = req.params.groupId as string;
            const userId = req.params.userId as string;

            await loadOwnedGroup(applicationId, groupId);
            await groupService.removeMember(groupId, userId);

            await auditService.logIdentityEvent(
                req.user!.id,
                "GROUP_MEMBER_REMOVED",
                applicationId,
                "GROUP",
                groupId,
                { userId },
                req.ip,
                req.get("User-Agent")
            );

            res.json({ message: "Member removed" });
        } catch (err) {
            next(err);
        }
    },

    async addRole(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const groupId = req.params.groupId as string;
            const roleId = req.params.roleId as string;

            await loadOwnedGroup(applicationId, groupId);
            await groupService.addRole(groupId, applicationId, roleId, req.user!.id);

            await auditService.logIdentityEvent(
                req.user!.id,
                "GROUP_ROLE_ASSIGNED",
                applicationId,
                "GROUP",
                groupId,
                { roleId },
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
            const groupId = req.params.groupId as string;
            const roleId = req.params.roleId as string;

            await loadOwnedGroup(applicationId, groupId);
            await groupService.removeRole(groupId, applicationId, roleId);

            await auditService.logIdentityEvent(
                req.user!.id,
                "GROUP_ROLE_REMOVED",
                applicationId,
                "GROUP",
                groupId,
                { roleId },
                req.ip,
                req.get("User-Agent")
            );

            res.json({ message: "Role removed" });
        } catch (err) {
            next(err);
        }
    },
};
