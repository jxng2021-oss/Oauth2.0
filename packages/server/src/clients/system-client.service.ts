// The "system" application isn't a developer-registered project — it's AuthCore's own
// identity, used to sign the access/refresh tokens behind dashboard logins (email, Google,
// GitHub). There must be exactly one of these for the whole server, not one per user, since
// unlike real applications there's no per-tenant isolation reason to split its signing key.
import crypto from "crypto";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../middleware/error.middleware.js";
import type { OAuthClient } from "../generated/prisma/client.js";

// Marks the application row created by this bootstrap so later calls can find the same one
// back by description, without depending on who ended up owning it (see below).
const GLOBAL_SYSTEM_DESCRIPTION = "Internal AuthCore system application — signs dashboard-login tokens for every user";

let cachedId: string | null = null;

export const systemClientService = {
    // Returns the singleton OAuthClient used to sign dashboard-login tokens (its .id for
    // internal FK/key lookups, its .clientId for the public value embedded in JWT claims).
    async getGlobalSystemClient(): Promise<OAuthClient> {
        if (cachedId) {
            const cached = await prisma.oAuthClient.findUnique({ where: { id: cachedId } });
            if (cached) return cached;
            cachedId = null;
        }

        // Already bootstrapped by this code in a prior run.
        const existing = await prisma.oAuthClient.findFirst({
            where: { name: "system", application: { name: "system", description: GLOBAL_SYSTEM_DESCRIPTION } },
            orderBy: { createdAt: "asc" },
        });

        if (existing) {
            cachedId = existing.id;
            return existing;
        }

        // Pre-existing installs may have per-user "system" applications left over from before
        // this became a singleton — adopt the admin's as canonical so we don't need a data migration.
        const legacyAdminOwned = await prisma.oAuthClient.findFirst({
            where: { name: "system", application: { name: "system", owner: { role: "ADMIN" } } },
            orderBy: { createdAt: "asc" },
        });

        if (legacyAdminOwned) {
            cachedId = legacyAdminOwned.id;
            return legacyAdminOwned;
        }

        // Nothing to adopt — bootstrap a fresh one. Ownership here is just a required FK (this
        // application is always filtered out of the console's application list), so prefer an
        // admin for tidiness but fall back to whichever user exists first — e.g. on a brand new
        // install, the very first person signing up won't be an admin yet, and there must still
        // be a system client for their own login to succeed.
        const owner =
            (await prisma.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" } })) ??
            (await prisma.user.findFirst({ orderBy: { createdAt: "asc" } }));

        if (!owner) {
            throw new AppError(500, "system_error", "Cannot provision the global system client: no users exist yet");
        }

        const workspace = await prisma.workspace.findFirst({ where: { ownerId: owner.id } });

        if (!workspace) {
            throw new AppError(
                500,
                "system_error",
                "Cannot provision the global system client: owner has no workspace"
            );
        }

        const application = await prisma.application.create({
            data: {
                name: "system",
                description: GLOBAL_SYSTEM_DESCRIPTION,
                ownerId: owner.id,
                workspaceId: workspace.id,
                isActive: true,
            },
        });

        const created = await prisma.oAuthClient.create({
            data: {
                applicationId: application.id,
                name: "system",
                clientId: crypto.randomUUID(),
                clientType: "CONFIDENTIAL",
                allowedScopes: "openid profile email",
                grantTypes: ["AUTHORIZATION_CODE", "REFRESH_TOKEN"],
                responseTypes: ["CODE"],
                tokenEndpointAuthMethod: "CLIENT_SECRET_BASIC",
                pkceRequired: false,
                enabled: true,
            },
        });

        cachedId = created.id;
        return created;
    },
};
