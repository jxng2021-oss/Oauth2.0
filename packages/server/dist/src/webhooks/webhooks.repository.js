import { prisma } from "../lib/prisma.js";
export const webhookRepository = {
    async create(data) {
        return prisma.webhookSubscription.create({
            data: {
                name: data.name,
                description: data.description,
                url: data.url,
                events: data.events,
                secret: data.secret,
                ownerId: data.ownerId,
                oauthClientId: data.oauthClientId,
                isActive: true,
            },
        });
    },
    async findByClient(oauthClientId) {
        return prisma.webhookSubscription.findMany({
            where: { oauthClientId, isActive: true },
            orderBy: { createdAt: "desc" },
        });
    },
    async findById(id) {
        return prisma.webhookSubscription.findUnique({
            where: { id },
        });
    },
    // Scoped to the specific OAuth client the event happened on — without this scope,
    // every client's webhooks would receive every other client's events.
    async findByEventForClient(event, oauthClientId) {
        return prisma.webhookSubscription.findMany({
            where: {
                events: { has: event },
                isActive: true,
                oauthClientId,
            },
        });
    },
    async update(id, data) {
        return prisma.webhookSubscription.update({
            where: { id },
            data,
        });
    },
    async recordDelivery(id, responseStatus) {
        return prisma.webhookSubscription.update({
            where: { id },
            data: {
                lastDeliveryAt: new Date(),
                lastResponseStatus: responseStatus,
            },
        });
    },
    async delete(id) {
        return prisma.webhookSubscription.update({
            where: { id },
            data: { isActive: false },
        });
    },
};
