import { prisma } from "../lib/prisma.js";
import type { Workspace } from "../generated/prisma/client.js";

// Only what the workspace switcher/list actually renders — slug, ownerId, createdAt,
// updatedAt are detail-only data and would otherwise be sent for every workspace a user has.
export interface WorkspaceSummary {
    id: string;
    name: string;
    logoUri: string | null;
    stage: string;
}

export const workspaceRepository = {

    async create(data: {
        name: string;
        slug: string;
        logoUri?: string;
        stage?: string;
        ownerId: string;
    }): Promise<Workspace> {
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
    async findAllByOwnerSummary(ownerId: string): Promise<WorkspaceSummary[]> {
        return prisma.workspace.findMany({
            where: { ownerId },
            select: { id: true, name: true, logoUri: true, stage: true },
            orderBy: { createdAt: "asc" },
        });
    },

    async findById(id: string): Promise<Workspace | null> {
        return prisma.workspace.findUnique({ where: { id } });
    },

    async findBySlug(slug: string): Promise<Workspace | null> {
        return prisma.workspace.findUnique({ where: { slug } });
    },

    async update(id: string, data: { name?: string; logoUri?: string; stage?: string }): Promise<Workspace> {
        return prisma.workspace.update({ where: { id }, data });
    },
};
