import { prisma } from "../lib/prisma";
import crypto from "crypto";
function flatten(row) {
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
const JOIN_INCLUDE = { redirectUris: true, application: true };
export const clientRepository = {
    async create(data) {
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
    async findById(id) {
        return this.findByClientId(id);
    },
    async findByClientId(id) {
        const row = await prisma.oAuthClient.findUnique({
            where: { id },
            include: JOIN_INCLUDE,
        });
        return row ? flatten(row) : null;
    },
    // Resolves the wire-protocol OAuth `client_id` (OAuthClient.clientId, the public value a
    // developer embeds in their app) rather than the internal row id used by console routes.
    async findByPublicClientId(publicClientId) {
        const row = await prisma.oAuthClient.findUnique({
            where: { clientId: publicClientId },
            include: JOIN_INCLUDE,
        });
        return row ? flatten(row) : null;
    },
    // Includes deactivated applications (they remain visible, with a countdown to
    // permanent deletion, until the retention job purges them) - only ones that have
    // actually been purged from the DB stop showing up here.
    async findAllByOwner(ownerId, workspaceId) {
        const rows = await prisma.oAuthClient.findMany({
            where: { application: { ownerId, workspaceId } },
            include: JOIN_INCLUDE,
            orderBy: { createdAt: "desc" },
        });
        return rows.map(flatten);
    },
    // Lean projection for the applications list page — see ClientSummary for why.
    async findAllByOwnerSummary(ownerId, workspaceId) {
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
    async findAll() {
        const rows = await prisma.oAuthClient.findMany({
            include: JOIN_INCLUDE,
            orderBy: { createdAt: "desc" },
        });
        return rows.map(flatten);
    },
    async update(id, data) {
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
        return (await this.findByClientId(id));
    },
    async updateSecret(id, secretHash) {
        await prisma.oAuthClient.update({
            where: { id },
            data: { clientSecretHash: secretHash },
        });
    },
    async deactivate(id) {
        const { applicationId } = await prisma.oAuthClient.findUniqueOrThrow({ where: { id }, select: { applicationId: true } });
        await prisma.application.update({
            where: { id: applicationId },
            data: { isActive: false, deactivatedAt: new Date() },
        });
    },
    async activate(id) {
        const { applicationId } = await prisma.oAuthClient.findUniqueOrThrow({ where: { id }, select: { applicationId: true } });
        await prisma.application.update({
            where: { id: applicationId },
            data: { isActive: true, deactivatedAt: null },
        });
    },
    async isOwner(id, userId) {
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
    async purgeOne(id) {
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
    async purgeDeactivatedBefore(cutoff) {
        const expired = await prisma.oAuthClient.findMany({
            where: { application: { isActive: false, deactivatedAt: { lte: cutoff } } },
            select: { id: true },
        });
        for (const { id } of expired) {
            await this.purgeOne(id);
        }
        return expired.map((c) => c.id);
    },
};
