import { prisma } from "../lib/prisma.js";
import crypto from "crypto";
import type { OAuthClient, RedirectUri, Application, Prisma } from "../generated/prisma/client.js";

// An OAuthClient's own honest shape — no borrowed Application fields anymore (that's what
// `flatten()` used to do, back when every Application had exactly one OAuthClient). Every
// caller that also needs the owning Application's fields (isActive, ownerId, signInMethods,
// appearance, mfaEnabled, passkeysEnabled, ...) gets the full Application row joined in, as
// the callers below do — e.g. the /oauth/authorize flow needs signInMethods/appearance/logoUri
// to render the hosted login/consent screens.
export type OAuthClientWithRedirectUris = OAuthClient & { redirectUris: RedirectUri[] };
export type OAuthClientWithApplication = OAuthClientWithRedirectUris & { application: Application };

const JOIN_INCLUDE = { redirectUris: true, application: true } as const;

// Only what the OAuth Clients list page renders per row.
export interface OAuthClientSummary {
    id: string;
    name: string;
    platform: string;
    clientId: string;
    enabled: boolean;
    clientType: string;
    createdAt: Date;
}

export const clientRepository = {
    // Creates one OAuthClient row under an existing Application — used both by
    // applications/application.service.ts (the app's default "Web" client, created in the
    // same transaction as the Application itself) and by this module's own createForApplication
    // (the "+ Create OAuth Client" flow for additional platforms).
    async create(
        data: {
            applicationId: string;
            name: string;
            platform: string;
            clientType: "PUBLIC" | "CONFIDENTIAL";
            allowedScopes: string;
            clientSecretHash?: string;
            redirectUris: string[];
        },
        tx: Prisma.TransactionClient = prisma
    ): Promise<OAuthClientWithApplication> {
        return tx.oAuthClient.create({
            data: {
                applicationId: data.applicationId,
                name: data.name,
                platform: data.platform,
                clientId: crypto.randomUUID(),
                clientType: data.clientType,
                allowedScopes: data.allowedScopes,
                clientSecretHash: data.clientSecretHash,
                grantTypes: ["AUTHORIZATION_CODE", "REFRESH_TOKEN"],
                responseTypes: ["CODE"],
                // CLIENT_SECRET_POST, not CLIENT_SECRET_BASIC: the token endpoint only ever reads
                // client_secret from the request body (token.controller.ts) — there is no
                // Authorization: Basic header parsing anywhere in this codebase. Registering
                // confidential clients as CLIENT_SECRET_BASIC would claim a transport that isn't
                // actually implemented (see Finding OAUTH-05, Ticket SEC-008's data-correctness
                // check).
                tokenEndpointAuthMethod: data.clientType === "CONFIDENTIAL" ? "CLIENT_SECRET_POST" : "NONE",
                pkceRequired: true,
                redirectUris: {
                    create: data.redirectUris.map((uri) => ({ redirectUri: uri })),
                },
            },
            include: JOIN_INCLUDE,
        });
    },

    async findById(id: string): Promise<OAuthClientWithApplication | null> {
        return this.findByClientId(id);
    },

    async findByClientId(id: string): Promise<OAuthClientWithApplication | null> {
        return prisma.oAuthClient.findUnique({ where: { id }, include: JOIN_INCLUDE });
    },

    // Resolves the wire-protocol OAuth `client_id` (OAuthClient.clientId, the public value a
    // developer embeds in their app) rather than the internal row id used by console routes.
    async findByPublicClientId(publicClientId: string): Promise<OAuthClientWithApplication | null> {
        return prisma.oAuthClient.findUnique({ where: { clientId: publicClientId }, include: JOIN_INCLUDE });
    },

    async findAllByApplication(applicationId: string): Promise<OAuthClientSummary[]> {
        const rows = await prisma.oAuthClient.findMany({
            where: { applicationId },
            select: {
                id: true,
                name: true,
                platform: true,
                clientId: true,
                enabled: true,
                clientType: true,
                createdAt: true,
            },
            orderBy: { createdAt: "asc" },
        });
        return rows;
    },

    async findAll(): Promise<OAuthClientWithApplication[]> {
        return prisma.oAuthClient.findMany({ include: JOIN_INCLUDE, orderBy: { createdAt: "desc" } });
    },

    async update(
        id: string,
        data: {
            name?: string;
            allowedScopes?: string;
            redirectUris?: string[];
            enabled?: boolean;
            accessTokenLifetimeSeconds?: number | null;
            refreshTokenLifetimeSeconds?: number | null;
            refreshRotationEnabled?: boolean;
        }
    ): Promise<OAuthClientWithApplication> {
        const { redirectUris, ...rest } = data;

        if (redirectUris) {
            await prisma.redirectUri.deleteMany({ where: { oauthClientId: id } });
            await prisma.redirectUri.createMany({
                data: redirectUris.map((uri) => ({ oauthClientId: id, redirectUri: uri })),
            });
        }

        await prisma.oAuthClient.update({ where: { id }, data: rest });

        return (await this.findByClientId(id))!;
    },

    async updateSecret(id: string, secretHash: string): Promise<void> {
        await prisma.oAuthClient.update({ where: { id }, data: { clientSecretHash: secretHash } });
    },

    async isOwner(id: string, userId: string): Promise<boolean> {
        const row = await prisma.oAuthClient.findUnique({
            where: { id },
            select: { application: { select: { ownerId: true } } },
        });
        return row?.application.ownerId === userId;
    },

    // Immediately and permanently deletes ONE OAuthClient — no retention window at this level
    // (that concept lives only at the Application level, see applications/application.repository.ts).
    // Cascades its own tokens/codes/keys/webhooks/api-keys; nulls (not deletes) audit log
    // references, same compliance-preserving pattern as the Application-level purge.
    async deleteOne(id: string): Promise<void> {
        await prisma.$transaction([
            prisma.authorizationCode.deleteMany({ where: { oauthClientId: id } }),
            prisma.accessToken.deleteMany({ where: { oauthClientId: id } }),
            prisma.refreshToken.deleteMany({ where: { oauthClientId: id } }),
            prisma.redirectUri.deleteMany({ where: { oauthClientId: id } }),
            prisma.signingKey.deleteMany({ where: { oauthClientId: id } }),
            prisma.webhookSubscription.deleteMany({ where: { oauthClientId: id } }),
            prisma.apiKey.deleteMany({ where: { oauthClientId: id } }),
            prisma.auditLog.updateMany({ where: { oauthClientId: id }, data: { oauthClientId: null } }),
            prisma.oAuthClient.delete({ where: { id } }),
        ]);
    },
};
