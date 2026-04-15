import { prisma } from "../lib/prisma";
import { WebhookEvent } from "./webhooks.types";

export interface WebhookSubscription {
    id: string;
    url: string;
    events: WebhookEvent[];
    secret: string;
    isActive: boolean;
    createdAt: Date;
}

export const webhookRepository = {

    async create(data: {
        url: string;
        events: WebhookEvent[];
        secret: string;
        ownerId: string;
    }) {

        return prisma.webhookSubscription.create({
            data: {
                url: data.url,
                events: data.events,
                secret: data.secret,
                ownerId: data.ownerId,
                isActive: true,
            },
        });
    },

    async findByOwner(ownerId: string) {

        return prisma.webhookSubscription.findMany({
            where: { ownerId, isActive: true },
        });
    },

    async findByEvent(event: WebhookEvent) {

        return prisma.webhookSubscription.findMany({
            where: {
                events: { has: event },
                isActive: true,
            },
        });
    },

    async update(id: string, data: Partial<WebhookSubscription>) {

        return prisma.webhookSubscription.update({
            where: { id },
            data,
        });
    },

    async delete(id: string) {

        return prisma.webhookSubscription.update({
            where: { id },
            data: { isActive: false },
        });
    },
};