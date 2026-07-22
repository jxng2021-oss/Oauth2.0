import { prisma } from "../lib/prisma.js";
export const workspaceRepository = {
    async create(data) {
        return prisma.workspace.create({
            data: {
                name: data.name,
                slug: data.slug,
                logoUri: data.logoUri,
                stage: data.stage ?? "dev",
                ownerId: data.ownerId,
            },
        });
    },
    // Lean projection for the workspace switcher/list — see WorkspaceSummary for why.
    async findAllByOwnerSummary(ownerId) {
        return prisma.workspace.findMany({
            where: { ownerId },
            select: { id: true, name: true, logoUri: true, stage: true },
            orderBy: { createdAt: "asc" },
        });
    },
    async findById(id) {
        return prisma.workspace.findUnique({ where: { id } });
    },
    async findBySlug(slug) {
        return prisma.workspace.findUnique({ where: { slug } });
    },
    async update(id, data) {
        return prisma.workspace.update({ where: { id }, data });
    },
};
