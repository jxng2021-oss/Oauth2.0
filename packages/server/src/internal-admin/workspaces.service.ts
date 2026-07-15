import { prisma } from "../lib/prisma.js";
import { AppError } from "../middleware/error.middleware.js";

export const internalAdminWorkspacesService = {

    async list({ page, limit, search }: { page: number; limit: number; search?: string }) {

        const where = search ? { name: { contains: search, mode: "insensitive" as const } } : {};

        const [workspaces, total] = await Promise.all([
            prisma.workspace.findMany({
                where,
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { createdAt: "desc" },
                include: { owner: { select: { id: true, email: true } }, _count: { select: { applications: true } } },
            }),
            prisma.workspace.count({ where }),
        ]);

        return { workspaces, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
    },

    async getDetail(workspaceId: string) {

        const workspace = await prisma.workspace.findUnique({
            where: { id: workspaceId },
            include: {
                owner: { select: { id: true, email: true } },
                applications: { select: { id: true, name: true, isActive: true } },
            },
        });

        if (!workspace) {
            throw new AppError(404, "workspace_not_found", "Workspace not found");
        }

        return workspace;
    },

    async delete(workspaceId: string) {
        return prisma.workspace.delete({ where: { id: workspaceId } });
    },
};
