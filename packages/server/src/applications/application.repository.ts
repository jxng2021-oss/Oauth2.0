import { prisma } from "../lib/prisma.js";
import type { Application } from "../generated/prisma/client.js";
import { clientOAuthProviderService } from "../clients/client-oauth-provider.service.js";

// Lean projection for the applications list page — everything else (workspaceId, ownerId, ...)
// is detail-page-only data. signInMethods itself isn't included — just the derived
// missingOAuthProviders, so the list page can flag an app incomplete without needing it.
export interface ApplicationSummary {
    id: string;
    name: string;
    description: string | null;
    logoUri: string | null;
    isActive: boolean;
    deactivatedAt: Date | null;
    createdAt: Date;
    oauthClientCount: number;
    missingOAuthProviders: string[];
}

export const applicationRepository = {
    async create(data: {
        name: string;
        description?: string;
        logoUri?: string;
        websiteUri?: string;
        signInMethods: string;
        appearance: string;
        ownerId: string;
        workspaceId: string;
    }): Promise<Application> {
        return prisma.application.create({
            data: {
                name: data.name,
                description: data.description,
                logoUri: data.logoUri,
                websiteUri: data.websiteUri,
                signInMethods: data.signInMethods,
                appearance: data.appearance,
                ownerId: data.ownerId,
                workspaceId: data.workspaceId,
            },
        });
    },

    async findById(id: string): Promise<Application | null> {
        return prisma.application.findUnique({ where: { id } });
    },

    async findAll(): Promise<Application[]> {
        return prisma.application.findMany({ orderBy: { createdAt: "desc" } });
    },

    // Includes deactivated applications (they remain visible, with a countdown to permanent
    // deletion, until the retention job purges them) — only ones actually purged stop showing.
    async findAllByOwnerSummary(ownerId: string, workspaceId: string): Promise<ApplicationSummary[]> {
        const rows = await prisma.application.findMany({
            where: { ownerId, workspaceId, name: { not: "system" } },
            select: {
                id: true,
                name: true,
                description: true,
                logoUri: true,
                isActive: true,
                deactivatedAt: true,
                createdAt: true,
                signInMethods: true,
                oauthProviders: { select: { provider: true } },
                _count: { select: { oauthClients: true } },
            },
            orderBy: { createdAt: "desc" },
        });

        return rows.map((r) => ({
            id: r.id,
            name: r.name,
            description: r.description,
            logoUri: r.logoUri,
            isActive: r.isActive,
            deactivatedAt: r.deactivatedAt,
            createdAt: r.createdAt,
            oauthClientCount: r._count.oauthClients,
            missingOAuthProviders: clientOAuthProviderService.getMissingOAuthProviders(
                r.signInMethods,
                r.oauthProviders.map((p) => p.provider)
            ),
        }));
    },

    async update(
        id: string,
        data: {
            name?: string;
            description?: string;
            logoUri?: string;
            websiteUri?: string;
            signInMethods?: string;
            appearance?: string;
            mfaEnabled?: boolean;
            mfaPolicy?: "OPTIONAL" | "REQUIRED";
            passkeysEnabled?: boolean;
            passkeysPolicy?: "OPTIONAL" | "REQUIRED";
        }
    ): Promise<Application> {
        return prisma.application.update({ where: { id }, data });
    },

    async deactivate(id: string): Promise<void> {
        await prisma.application.update({
            where: { id },
            data: { isActive: false, deactivatedAt: new Date() },
        });
    },

    async activate(id: string): Promise<void> {
        await prisma.application.update({
            where: { id },
            data: { isActive: true, deactivatedAt: null },
        });
    },

    async isOwner(id: string, userId: string): Promise<boolean> {
        const row = await prisma.application.findUnique({ where: { id }, select: { ownerId: true } });
        return row?.ownerId === userId;
    },

    // Permanently deletes an Application and every one of its OAuthClients right now — used
    // both by the retention job (once deactivated past the retention window) and by the owner
    // explicitly skipping the retention window. Audit logs are kept for compliance — only
    // their application/oauthClient references are cleared — while ephemeral OAuth artifacts
    // (codes, tokens, consents, redirect URIs, stored provider credentials, signing keys,
    // webhooks, API keys) are removed outright across every client under this application.
    async purgeOne(id: string): Promise<void> {
        const clientIds = (
            await prisma.oAuthClient.findMany({ where: { applicationId: id }, select: { id: true } })
        ).map((c) => c.id);

        await prisma.$transaction([
            prisma.authorizationCode.deleteMany({ where: { oauthClientId: { in: clientIds } } }),
            prisma.accessToken.deleteMany({ where: { oauthClientId: { in: clientIds } } }),
            prisma.refreshToken.deleteMany({ where: { oauthClientId: { in: clientIds } } }),
            prisma.userConsent.deleteMany({ where: { applicationId: id } }),
            prisma.redirectUri.deleteMany({ where: { oauthClientId: { in: clientIds } } }),
            prisma.signingKey.deleteMany({ where: { oauthClientId: { in: clientIds } } }),
            prisma.webhookSubscription.deleteMany({ where: { oauthClientId: { in: clientIds } } }),
            prisma.apiKey.deleteMany({ where: { oauthClientId: { in: clientIds } } }),
            prisma.auditLog.updateMany({ where: { oauthClientId: { in: clientIds } }, data: { oauthClientId: null } }),
            prisma.applicationOAuthProvider.deleteMany({ where: { applicationId: id } }),
            prisma.auditLog.updateMany({ where: { applicationId: id }, data: { applicationId: null } }),
            prisma.oAuthClient.deleteMany({ where: { applicationId: id } }),
            prisma.application.delete({ where: { id } }),
        ]);
    },

    // Permanently deletes every application that's been deactivated for longer than the
    // retention window (see purgeOne for what that entails).
    async purgeDeactivatedBefore(cutoff: Date): Promise<string[]> {
        const expired = await prisma.application.findMany({
            where: { isActive: false, deactivatedAt: { lte: cutoff } },
            select: { id: true },
        });

        for (const { id } of expired) {
            await this.purgeOne(id);
        }

        return expired.map((a) => a.id);
    },
};
