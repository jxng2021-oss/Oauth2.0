import { prisma } from "../lib/prisma";
export const clientRepository = {
    async create(data) {
        return prisma.client.create({
            data: {
                // Let Prisma auto-generate the UUID for 'id'
                name: data.name,
                description: data.description,
                logoUri: data.logoUri,
                websiteUri: data.websiteUri,
                clientType: data.clientType,
                allowedScopes: data.allowedScopes,
                signInMethods: data.signInMethods,
                appearance: data.appearance,
                ownerId: data.ownerId,
                workspaceId: data.workspaceId,
                clientSecretHash: data.clientSecretHash,
                redirectUris: {
                    create: data.redirectUris.map((uri) => ({
                        redirectUri: uri
                        // Don't include clientId here - Prisma will use the parent's id
                    })),
                },
            },
            include: { redirectUris: true },
        });
    },
    // Changed: id is now string (UUID), not number
    async findById(id) {
        return prisma.client.findUnique({
            where: { id },
            include: { redirectUris: true },
        });
    },
    async findByClientId(clientId) {
        return prisma.client.findUnique({
            where: { id: clientId },
            include: { redirectUris: true },
        });
    },
    // Includes deactivated clients (they remain visible, with a countdown to
    // permanent deletion, until the retention job purges them) - only clients
    // that have actually been purged from the DB stop showing up here.
    async findAllByOwner(ownerId, workspaceId) {
        return prisma.client.findMany({
            where: { ownerId, workspaceId },
            include: { redirectUris: true },
            orderBy: { createdAt: "desc" },
        });
    },
    // Lean projection for the applications list page — see ClientSummary for why.
    async findAllByOwnerSummary(ownerId, workspaceId) {
        return prisma.client.findMany({
            where: { ownerId, workspaceId, name: { not: "system" } },
            select: {
                id: true,
                name: true,
                description: true,
                logoUri: true,
                clientType: true,
                isActive: true,
                deactivatedAt: true,
                createdAt: true,
            },
            orderBy: { createdAt: "desc" },
        });
    },
    async findAll() {
        return prisma.client.findMany({
            include: { redirectUris: true },
            orderBy: { createdAt: "desc" },
        });
    },
    async update(clientId, data) {
        // First find the client by its clientId to get internal id
        const existingClient = await prisma.client.findUnique({
            where: { id: clientId },
            select: { id: true }
        });
        if (!existingClient) {
            throw new Error("Client not found");
        }
        // If redirect URIs are being updated, replace them entirely
        if (data.redirectUris) {
            await prisma.clientRedirectUri.deleteMany({
                where: { clientId: existingClient.id }
            });
            await prisma.clientRedirectUri.createMany({
                data: data.redirectUris.map((uri) => ({
                    clientId: existingClient.id,
                    redirectUri: uri,
                })),
            });
        }
        const { redirectUris, ...rest } = data;
        return prisma.client.update({
            where: { id: existingClient.id },
            data: rest,
            include: { redirectUris: true },
        });
    },
    // Changed: id is now string (UUID)
    async updateSecret(id, secretHash) {
        await prisma.client.update({
            where: { id },
            data: { clientSecretHash: secretHash },
        });
    },
    // Changed: id is now string (UUID)
    async deactivate(id) {
        await prisma.client.update({
            where: { id },
            data: { isActive: false, deactivatedAt: new Date() },
        });
    },
    async activate(id) {
        await prisma.client.update({
            where: { id },
            data: { isActive: true, deactivatedAt: null },
        });
    },
    async isOwner(clientId, userId) {
        const client = await prisma.client.findUnique({
            where: { id: clientId },
            select: { ownerId: true },
        });
        return client?.ownerId === userId;
    },
    // Permanently deletes one client right now — used both by the retention job (once a
    // client has been deactivated past the retention window) and by the owner explicitly
    // choosing to skip the retention window from the client detail page. Audit logs are kept
    // for compliance - only their client reference is cleared - while ephemeral OAuth
    // artifacts (codes, tokens, consents, redirect URIs, stored provider credentials) are
    // removed outright.
    async purgeOne(id) {
        await prisma.$transaction([
            prisma.authorizationCode.deleteMany({ where: { clientId: id } }),
            prisma.accessToken.deleteMany({ where: { clientId: id } }),
            prisma.refreshToken.deleteMany({ where: { clientId: id } }),
            prisma.userConsent.deleteMany({ where: { clientId: id } }),
            prisma.clientRedirectUri.deleteMany({ where: { clientId: id } }),
            prisma.clientOAuthProvider.deleteMany({ where: { clientId: id } }),
            prisma.signingKey.deleteMany({ where: { clientId: id } }),
            prisma.webhookSubscription.deleteMany({ where: { clientId: id } }),
            prisma.apiKey.deleteMany({ where: { clientId: id } }),
            prisma.auditLog.updateMany({ where: { clientId: id }, data: { clientId: null } }),
            prisma.client.delete({ where: { id } }),
        ]);
    },
    // Permanently deletes every client that's been deactivated for longer than the retention
    // window (see purgeOne for what that entails).
    async purgeDeactivatedBefore(cutoff) {
        const expired = await prisma.client.findMany({
            where: { isActive: false, deactivatedAt: { lte: cutoff } },
            select: { id: true },
        });
        for (const { id } of expired) {
            await this.purgeOne(id);
        }
        return expired.map((c) => c.id);
    },
};
