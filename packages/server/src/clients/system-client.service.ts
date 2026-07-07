// The "system" client isn't a developer-registered OAuth application — it's AuthCore's own
// identity, used to sign the access/refresh tokens behind dashboard logins (email, Google,
// GitHub). There must be exactly one of these for the whole server, not one per user, since
// unlike real applications there's no per-tenant isolation reason to split its signing key.
import { prisma } from "../lib/prisma";
import { AppError } from "../middleware/error.middleware";
import type { Client } from "../generated/prisma/client";

// Marks the client row created by this bootstrap so later calls can find the same one back
// by description, without depending on who ended up owning it (see below).
const GLOBAL_SYSTEM_DESCRIPTION = "Internal AuthCore system client — signs dashboard-login tokens for every user";

let cachedId: string | null = null;

export const systemClientService = {

    async getGlobalSystemClient(): Promise<Client> {

        if (cachedId) {
            const cached = await prisma.client.findUnique({ where: { id: cachedId } });
            if (cached) return cached;
            cachedId = null;
        }

        // Already bootstrapped by this code in a prior run.
        const existing = await prisma.client.findFirst({
            where: { name: "system", description: GLOBAL_SYSTEM_DESCRIPTION },
            orderBy: { createdAt: "asc" },
        });

        if (existing) {
            cachedId = existing.id;
            return existing;
        }

        // Pre-existing installs may have per-user "system" clients left over from before this
        // became a singleton — adopt the admin's as canonical so we don't need a data migration.
        const legacyAdminOwned = await prisma.client.findFirst({
            where: { name: "system", owner: { role: "ADMIN" } },
            orderBy: { createdAt: "asc" },
        });

        if (legacyAdminOwned) {
            cachedId = legacyAdminOwned.id;
            return legacyAdminOwned;
        }

        // Nothing to adopt — bootstrap a fresh one. Ownership here is just a required FK (this
        // client is always filtered out of the console's client list), so prefer an admin for
        // tidiness but fall back to whichever user exists first — e.g. on a brand new install,
        // the very first person signing up won't be an admin yet, and there must still be a
        // system client for their own login to succeed.
        const owner = await prisma.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" } })
            ?? await prisma.user.findFirst({ orderBy: { createdAt: "asc" } });

        if (!owner) {
            throw new AppError(500, "system_error", "Cannot provision the global system client: no users exist yet");
        }

        const workspace = await prisma.workspace.findFirst({ where: { ownerId: owner.id } });

        if (!workspace) {
            throw new AppError(500, "system_error", "Cannot provision the global system client: owner has no workspace");
        }

        const created = await prisma.client.create({
            data: {
                name: "system",
                description: GLOBAL_SYSTEM_DESCRIPTION,
                clientType: "CONFIDENTIAL",
                allowedScopes: "openid profile email",
                ownerId: owner.id,
                workspaceId: workspace.id,
                isActive: true,
            },
        });

        cachedId = created.id;
        return created;
    },
};
