import { prisma } from "../lib/prisma";
import { WebhookEvent } from "./webhooks.types";

export interface WebhookSubscription {
    id: string;
    name: string;
    description: string | null;
    url: string;
    events: WebhookEvent[];
    secret: string;
    isActive: boolean;
    createdAt: Date;
}

export const webhookRepository = {

    async create(data: {
        name: string;
        description?: string;
        url: string;
        events: WebhookEvent[];
        secret: string;
        ownerId: string;
        clientId: string;
    }) {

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

    async findByClient(clientId: string) {

        return prisma.webhookSubscription.findMany({
            where: { clientId, isActive: true },
            orderBy: { createdAt: "desc" },
        });
    },

    async findById(id: string) {

        return prisma.webhookSubscription.findUnique({
            where: { id },
        });
    },

    // Scoped to the specific application the event happened on — without this scope,
    // every application's webhooks would receive every other application's events.
    async findByEventForClient(event: WebhookEvent, clientId: string) {

        return prisma.webhookSubscription.findMany({
            where: {
                events: { has: event },
                isActive: true,
                clientId,
            },
        });
    },

    async update(id: string, data: Partial<Pick<WebhookSubscription, "name" | "description" | "url" | "events">>) {

        return prisma.webhookSubscription.update({
            where: { id },
            data,
        });
    },

    async recordDelivery(id: string, responseStatus: number | null) {

        return prisma.webhookSubscription.update({
            where: { id },
            data: {
                lastDeliveryAt: new Date(),
                lastResponseStatus: responseStatus,
            },
        });
    },

    async delete(id: string) {

        return prisma.webhookSubscription.update({
            where: { id },
            data: { isActive: false },
        });
    },
};
