import { prisma } from "../lib/prisma";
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
                clientId: data.clientId,
                isActive: true,
            },
        });
    },
    async findByClient(clientId) {
        return prisma.webhookSubscription.findMany({
            where: { clientId, isActive: true },
            orderBy: { createdAt: "desc" },
        });
    },
    async findById(id) {
        return prisma.webhookSubscription.findUnique({
            where: { id },
        });
    },
    // Scoped to the specific application the event happened on — without this scope,
    // every application's webhooks would receive every other application's events.
    async findByEventForClient(event, clientId) {
        return prisma.webhookSubscription.findMany({
            where: {
                events: { has: event },
                isActive: true,
                clientId,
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
