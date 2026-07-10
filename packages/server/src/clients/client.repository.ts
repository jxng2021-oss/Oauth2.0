import { prisma } from "../lib/prisma";
import crypto from "crypto";
import type { Application, OAuthClient, RedirectUri } from "../generated/prisma/client";

// Each Application has exactly one OAuthClient today — the console still presents "one
// application = one set of OAuth credentials" rather than exposing multiple per-platform
// OAuth clients per project. This merges the two rows into the flat shape the rest of the
// codebase (authorize/token flow, admin, audit, console API) operates on. `id` is always the
// OAuthClient's row id — the value used everywhere as "the client id" for tokens, consents,
// signing keys, webhooks, and API keys — while `applicationId` is the owning project.
export type ClientWithRedirectUris = Pick<Application,
    "name" | "description" | "logoUri" | "websiteUri" | "signInMethods" | "appearance" | "mfaEnabled" |
    "isActive" | "deactivatedAt" | "ownerId" | "workspaceId" | "createdAt" | "updatedAt"
> & Pick<OAuthClient,
    "clientType" | "allowedScopes" | "clientSecretHash"
> & {
    id: string;
    applicationId: string;
    publicClientId: string;
    redirectUris: RedirectUri[];
};

// Only what the applications list page actually renders — id, name, description, logo,
// type, and status/timing. Everything else (workspaceId, signInMethods, allowedScopes,
// redirectUris, ownerId, clientSecretHash, ...) is detail-page-only data and would otherwise
// be sent 20x over for a developer with 20 applications.
export interface ClientSummary {
    id: string;
    name: string;
    description: string | null;
    logoUri: string | null;
    clientType: string;
    isActive: boolean;
    deactivatedAt: Date | null;
    createdAt: Date;
}

type OAuthClientWithJoins = OAuthClient & { redirectUris: RedirectUri[]; application: Application };

function flatten(row: OAuthClientWithJoins): ClientWithRedirectUris {
    const { application, redirectUris, id, clientType, allowedScopes, clientSecretHash, clientId } = row;
    return {
        id,
        applicationId: application.id,
        name: application.name,
        description: application.description,
        logoUri: application.logoUri,
        websiteUri: application.websiteUri,
        signInMethods: application.signInMethods,
        appearance: application.appearance,
        mfaEnabled: application.mfaEnabled,
        isActive: application.isActive,
        deactivatedAt: application.deactivatedAt,
        ownerId: application.ownerId,
        workspaceId: application.workspaceId,
        createdAt: application.createdAt,
        updatedAt: application.updatedAt,
        clientType,
        allowedScopes,
        clientSecretHash,
        publicClientId: clientId,
        redirectUris,
    };
}

const JOIN_INCLUDE = { redirectUris: true, application: true } as const;

export const clientRepository = {

    async create(data: {
        name: string,
        description?: string;
        logoUri?: string;
        websiteUri?: string;
        clientType: "PUBLIC" | "CONFIDENTIAL";
        allowedScopes: string;
        signInMethods: string;
        appearance: string;
        ownerId: string;
        workspaceId: string;
        clientSecretHash?: string;
        redirectUris: string[];
    }): Promise<ClientWithRedirectUris> {

        const application = await prisma.application.create({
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

        const oauthClient = await prisma.oAuthClient.create({
            data: {
                applicationId: application.id,
                name: data.name,
                clientId: crypto.randomUUID(),
                clientType: data.clientType,
                allowedScopes: data.allowedScopes,
                clientSecretHash: data.clientSecretHash,
                grantTypes: data.clientType === "CONFIDENTIAL"
                    ? ["AUTHORIZATION_CODE", "REFRESH_TOKEN"]
                    : ["AUTHORIZATION_CODE", "REFRESH_TOKEN"],
                responseTypes: ["CODE"],
                tokenEndpointAuthMethod: data.clientType === "CONFIDENTIAL" ? "CLIENT_SECRET_BASIC" : "NONE",
                pkceRequired: true,
                redirectUris: {
                    create: data.redirectUris.map((uri) => ({ redirectUri: uri })),
                },
            },
            include: JOIN_INCLUDE,
        });

        return flatten({ ...oauthClient, application });
    },

    async findById(id: string): Promise<ClientWithRedirectUris | null> {
        return this.findByClientId(id);
    },

    async findByClientId(id: string): Promise<ClientWithRedirectUris | null> {
        const row = await prisma.oAuthClient.findUnique({
            where: { id },
            include: JOIN_INCLUDE,
        });
        return row ? flatten(row) : null;
    },

    // Resolves the wire-protocol OAuth `client_id` (OAuthClient.clientId, the public value a
    // developer embeds in their app) rather than the internal row id used by console routes.
    async findByPublicClientId(publicClientId: string): Promise<ClientWithRedirectUris | null> {
        const row = await prisma.oAuthClient.findUnique({
            where: { clientId: publicClientId },
            include: JOIN_INCLUDE,
        });
        return row ? flatten(row) : null;
    },

    // Includes deactivated applications (they remain visible, with a countdown to
    // permanent deletion, until the retention job purges them) - only ones that have
    // actually been purged from the DB stop showing up here.
    async findAllByOwner(ownerId: string, workspaceId: string): Promise<ClientWithRedirectUris[]> {
        const rows = await prisma.oAuthClient.findMany({
            where: { application: { ownerId, workspaceId } },
            include: JOIN_INCLUDE,
            orderBy: { createdAt: "desc" },
        });
        return rows.map(flatten);
    },

    // Lean projection for the applications list page — see ClientSummary for why.
    async findAllByOwnerSummary(ownerId: string, workspaceId: string): Promise<ClientSummary[]> {
        const rows = await prisma.oAuthClient.findMany({
            where: { application: { ownerId, workspaceId, name: { not: "system" } } },
            select: {
                id: true,
                clientType: true,
                application: {
                    select: { name: true, description: true, logoUri: true, isActive: true, deactivatedAt: true, createdAt: true },
                },
            },
            orderBy: { createdAt: "desc" },
        });

        return rows.map((r) => ({
            id: r.id,
            name: r.application.name,
            description: r.application.description,
            logoUri: r.application.logoUri,
            clientType: r.clientType,
            isActive: r.application.isActive,
            deactivatedAt: r.application.deactivatedAt,
            createdAt: r.application.createdAt,
        }));
    },

    async findAll(): Promise<ClientWithRedirectUris[]> {
        const rows = await prisma.oAuthClient.findMany({
            include: JOIN_INCLUDE,
            orderBy: { createdAt: "desc" },
        });
        return rows.map(flatten);
    },

    async update(
        id: string,
        data: {
            name?: string;
            description?: string;
            logoUri?: string;
            websiteUri?: string;
            allowedScopes?: string;
            signInMethods?: string;
            appearance?: string;
            mfaEnabled?: boolean;
            redirectUris?: string[];
        }
    ): Promise<ClientWithRedirectUris> {

        const existing = await prisma.oAuthClient.findUnique({ where: { id }, select: { id: true, applicationId: true } });

        if (!existing) {
            throw new Error("Client not found");
        }

        // If redirect URIs are being updated, replace them entirely
        if (data.redirectUris) {
            await prisma.redirectUri.deleteMany({ where: { oauthClientId: existing.id } });
            await prisma.redirectUri.createMany({
                data: data.redirectUris.map((uri) => ({
                    oauthClientId: existing.id,
                    redirectUri: uri,
                })),
            });
        }

        const { name, description, logoUri, websiteUri, signInMethods, appearance, mfaEnabled } = data;

        await prisma.application.update({
            where: { id: existing.applicationId },
            data: { name, description, logoUri, websiteUri, signInMethods, appearance, mfaEnabled },
        });

        if (data.allowedScopes !== undefined || data.name !== undefined) {
            await prisma.oAuthClient.update({
                where: { id: existing.id },
                data: {
                    allowedScopes: data.allowedScopes,
                    ...(data.name !== undefined && { name: data.name }),
                },
            });
        }

        return (await this.findByClientId(id))!;
    },

    async updateSecret(id: string, secretHash: string): Promise<void> {
        await prisma.oAuthClient.update({
            where: { id },
            data: { clientSecretHash: secretHash },
        });
    },

    async deactivate(id: string): Promise<void> {
        const { applicationId } = await prisma.oAuthClient.findUniqueOrThrow({ where: { id }, select: { applicationId: true } });
        await prisma.application.update({
            where: { id: applicationId },
            data: { isActive: false, deactivatedAt: new Date() },
        });
    },

    async activate(id: string): Promise<void> {
        const { applicationId } = await prisma.oAuthClient.findUniqueOrThrow({ where: { id }, select: { applicationId: true } });
        await prisma.application.update({
            where: { id: applicationId },
            data: { isActive: true, deactivatedAt: null },
        });
    },

    async isOwner(id: string, userId: string): Promise<boolean> {
        const row = await prisma.oAuthClient.findUnique({
            where: { id },
            select: { application: { select: { ownerId: true } } },
        });
        return row?.application.ownerId === userId;
    },

    // Permanently deletes one application (+ its OAuth client) right now — used both by the
    // retention job (once deactivated past the retention window) and by the owner explicitly
    // choosing to skip the retention window from the application detail page. Audit logs are
    // kept for compliance — only their client/application references are cleared — while
    // ephemeral OAuth artifacts (codes, tokens, consents, redirect URIs, stored provider
    // credentials) are removed outright.
    async purgeOne(id: string): Promise<void> {
        const { applicationId } = await prisma.oAuthClient.findUniqueOrThrow({ where: { id }, select: { applicationId: true } });

        await prisma.$transaction([
            prisma.authorizationCode.deleteMany({ where: { oauthClientId: id } }),
            prisma.accessToken.deleteMany({ where: { oauthClientId: id } }),
            prisma.refreshToken.deleteMany({ where: { oauthClientId: id } }),
            prisma.userConsent.deleteMany({ where: { oauthClientId: id } }),
            prisma.redirectUri.deleteMany({ where: { oauthClientId: id } }),
            prisma.signingKey.deleteMany({ where: { oauthClientId: id } }),
            prisma.webhookSubscription.deleteMany({ where: { oauthClientId: id } }),
            prisma.apiKey.deleteMany({ where: { oauthClientId: id } }),
            prisma.auditLog.updateMany({ where: { oauthClientId: id }, data: { oauthClientId: null } }),
            prisma.applicationOAuthProvider.deleteMany({ where: { applicationId } }),
            prisma.auditLog.updateMany({ where: { applicationId }, data: { applicationId: null } }),
            prisma.oAuthClient.delete({ where: { id } }),
            prisma.application.delete({ where: { id: applicationId } }),
        ]);
    },

    // Permanently deletes every application that's been deactivated for longer than the
    // retention window (see purgeOne for what that entails).
    async purgeDeactivatedBefore(cutoff: Date): Promise<string[]> {
        const expired = await prisma.oAuthClient.findMany({
            where: { application: { isActive: false, deactivatedAt: { lte: cutoff } } },
            select: { id: true },
        });

        for (const { id } of expired) {
            await this.purgeOne(id);
        }

        return expired.map((c) => c.id);
    },
}
