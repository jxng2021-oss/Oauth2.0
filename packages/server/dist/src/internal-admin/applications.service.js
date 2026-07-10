import { prisma } from "../lib/prisma";
import { AppError } from "../middleware/error.middleware";
import { clientRepository } from "../clients/client.repository";
export const internalAdminApplicationsService = {
    async list({ page, limit, search }) {
        const where = search ? { name: { contains: search, mode: "insensitive" } } : {};
        const [applications, total] = await Promise.all([
            prisma.application.findMany({
                where,
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { createdAt: "desc" },
                include: {
                    owner: { select: { id: true, email: true } },
                    _count: { select: { oauthClients: true } },
                },
            }),
            prisma.application.count({ where }),
        ]);
        return { applications, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
    },
    async getDetail(applicationId) {
        const application = await prisma.application.findUnique({
            where: { id: applicationId },
            include: {
                owner: { select: { id: true, email: true } },
                workspace: { select: { id: true, name: true } },
                oauthClients: { include: { redirectUris: true } },
            },
        });
        if (!application) {
            throw new AppError(404, "application_not_found", "Application not found");
        }
        return application;
    },
    async setActive(applicationId, isActive) {
        return prisma.application.update({
            where: { id: applicationId },
            data: { isActive, deactivatedAt: isActive ? null : new Date() },
        });
    },
    async delete(applicationId) {
        // Cascades to OAuthClients/RedirectUris (onDelete: Cascade in schema).
        return prisma.application.delete({ where: { id: applicationId } });
    },
    async listOAuthClients({ page, limit }) {
        const [clients, total] = await Promise.all([
            prisma.oAuthClient.findMany({
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { createdAt: "desc" },
                include: { application: { select: { id: true, name: true, ownerId: true } } },
            }),
            prisma.oAuthClient.count(),
        ]);
        return { clients, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
    },
    async getOAuthClientDetail(oauthClientId) {
        const client = await clientRepository.findByClientId(oauthClientId);
        if (!client)
            throw new AppError(404, "oauth_client_not_found", "OAuth client not found");
        return client;
    },
    async setOAuthClientEnabled(oauthClientId, enabled) {
        return prisma.oAuthClient.update({ where: { id: oauthClientId }, data: { enabled } });
    },
    async deleteOAuthClient(oauthClientId) {
        return prisma.oAuthClient.delete({ where: { id: oauthClientId } });
    },
};
