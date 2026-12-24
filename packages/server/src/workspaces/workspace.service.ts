import crypto from "crypto";
import { AppError } from "../middleware/error.middleware.js";
import { workspaceRepository, type WorkspaceSummary } from "./workspace.repository.js";
import type { Workspace } from "../generated/prisma/client.js";

const ALLOWED_STAGES = ["dev", "staging", "prod"];

function slugify(input: string): string {
    return (
        input
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, "-")
            // Runs were collapsed to one "-" above, so a single leading/trailing dash is all there is
            // to trim (and this pattern, unlike /^-+|-+$/, is linear on any input).
            .replace(/^-|-$/g, "")
            .slice(0, 50)
    );
}

export const workspaceService = {
    validateStage(stage: string): string {
        if (!ALLOWED_STAGES.includes(stage)) {
            throw new AppError(400, "invalid_stage", `Invalid stage: ${stage}`);
        }
        return stage;
    },

    /** Auto-provisioned on registration — always named "Personal", never collides since it's
     * the very first workspace a fresh user gets. */
    async createPersonalWorkspace(ownerId: string): Promise<Workspace> {
        const slug = `personal-${ownerId.slice(0, 8)}`;
        return workspaceRepository.create({ name: "Personal", slug, stage: "dev", ownerId });
    },

    async create(
        ownerId: string,
        data: { name: string; slug?: string; logoUri?: string; stage?: string }
    ): Promise<Workspace> {
        const stage = data.stage ? this.validateStage(data.stage) : "dev";

        const baseSlug = slugify(data.slug || data.name);

        if (!baseSlug) {
            throw new AppError(400, "invalid_slug", "Could not derive a valid slug from that name");
        }

        // Slugs are globally unique — if taken, suffix with a short random tag rather than
        // rejecting outright, since two devs independently naming a workspace "Acme" is common.
        let slug = baseSlug;
        if (await workspaceRepository.findBySlug(slug)) {
            slug = `${baseSlug}-${crypto.randomBytes(3).toString("hex")}`;
        }

        return workspaceRepository.create({
            name: data.name,
            slug,
            logoUri: data.logoUri,
            stage,
            ownerId,
        });
    },

    async listMine(ownerId: string): Promise<WorkspaceSummary[]> {
        return workspaceRepository.findAllByOwnerSummary(ownerId);
    },

    /** Validates the requesting user actually owns this workspace before any scoped query
     * is allowed to run against it. */
    async requireOwned(workspaceId: string, ownerId: string): Promise<Workspace> {
        const workspace = await workspaceRepository.findById(workspaceId);

        if (!workspace || workspace.ownerId !== ownerId) {
            throw new AppError(403, "invalid_workspace", "Workspace not found or not owned by you");
        }

        return workspace;
    },

    async update(
        workspaceId: string,
        ownerId: string,
        data: { name?: string; logoUri?: string; stage?: string }
    ): Promise<Workspace> {
        await this.requireOwned(workspaceId, ownerId);

        if (data.stage) this.validateStage(data.stage);

        return workspaceRepository.update(workspaceId, data);
    },
};
