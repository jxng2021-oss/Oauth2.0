import { prisma } from "../lib/prisma";
import type { Client, ClientRedirectUri } from "../generated/prisma/client";

export type ClientWithRedirectUris = Client & {
    redirectUris: ClientRedirectUri[];
};

export const clientRepository = {

    async create(data: {
        name: string,
        description?: string;
        logoUri?: string;
        websiteUri?: string;
        clientType: "PUBLIC" | "CONFIDENTIAL";
        allowedScopes: string;
        ownerId: string;
        clientSecretHash?: string;
        redirectUris: string[];
    }): Promise<ClientWithRedirectUris> {

        return prisma.client.create({
            data: {
                // Let Prisma auto-generate the UUID for 'id'
                name: data.name,
                description: data.description,
                logoUri: data.logoUri,
                websiteUri: data.websiteUri,
                clientType: data.clientType,
                allowedScopes: data.allowedScopes,
                ownerId: data.ownerId,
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
    async findById(id: string): Promise<ClientWithRedirectUris | null> {
        return prisma.client.findUnique({
            where: { id },
            include: { redirectUris: true },
        });
    },

    async findByClientId(clientId: string): Promise<ClientWithRedirectUris | null> {
        return prisma.client.findUnique({
            where: { id: clientId },
            include: { redirectUris: true },
        });
    },

    async findAllByOwner(ownerId: string): Promise<ClientWithRedirectUris[]> {
        return prisma.client.findMany({
            where: { ownerId, isActive: true },
            include: { redirectUris: true },
            orderBy: { createdAt: "desc" },
        });
    },

    async findAll(): Promise<ClientWithRedirectUris[]> {
        return prisma.client.findMany({
            include: { redirectUris: true },
            orderBy: { createdAt: "desc" },
        });
    },

    async update(
        clientId: string,
        data: {
            name?: string;
            description?: string;
            logoUri?: string;
            websiteUri?: string;
            allowedScopes?: string;
            redirectUris?: string[];
        }
    ): Promise<ClientWithRedirectUris> {
        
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
    async updateSecret(id: string, secretHash: string): Promise<void> {
        await prisma.client.update({
            where: { id },
            data: { clientSecretHash: secretHash },
        });
    },

    // Changed: id is now string (UUID)
    async deactivate(id: string): Promise<void> {
        await prisma.client.update({
            where: { id },
            data: { isActive: false },
        });
    },

    async isOwner(clientId: string, userId: string): Promise<boolean> {
        const client = await prisma.client.findUnique({
            where: { id: clientId },
            select: { ownerId: true },
        });
        return client?.ownerId === userId;
    },
}