import { prisma } from "../lib/prisma.js";
import { AppError } from "../middleware/error.middleware.js";
import { clientRepository } from "../clients/client.repository.js";

export const internalAdminApplicationsService = {

    async list({ page, limit, search }: { page: number; limit: number; search?: string }) {

        const where = search ? { name: { contains: search, mode: "insensitive" as const } } : {};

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

    async getDetail(applicationId: string) {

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

    async setActive(applicationId: string, isActive: boolean) {
        return prisma.application.update({
            where: { id: applicationId },
            data: { isActive, deactivatedAt: isActive ? null : new Date() },
        });
    },

    async delete(applicationId: string) {
        // Cascades to OAuthClients/RedirectUris (onDelete: Cascade in schema).
        return prisma.application.delete({ where: { id: applicationId } });
    },

    async listOAuthClients({ page, limit }: { page: number; limit: number }) {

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

    async getOAuthClientDetail(oauthClientId: string) {
        const client = await clientRepository.findByClientId(oauthClientId);
        if (!client) throw new AppError(404, "oauth_client_not_found", "OAuth client not found");
        return client;
    },

    async setOAuthClientEnabled(oauthClientId: string, enabled: boolean) {
        return prisma.oAuthClient.update({ where: { id: oauthClientId }, data: { enabled } });
    },

    // Finding OAUTH-03 / Ticket SEC-040 — disabling refresh-token rotation removes reuse
    // detection for this client's refresh tokens entirely; previously a low-friction,
    // self-service, unaudited client-owner action, now admin-only (see
    // internalAdminApplicationsController.setOAuthClientRefreshRotation for the audit trail).
    async setOAuthClientRefreshRotation(oauthClientId: string, refreshRotationEnabled: boolean) {
        const client = await prisma.oAuthClient.findUnique({ where: { id: oauthClientId } });

        if (!client) {
            throw new AppError(404, "client_not_found", "OAuth client not found");
        }

        return prisma.oAuthClient.update({ where: { id: oauthClientId }, data: { refreshRotationEnabled } });
    },

    // PKCE can only be relaxed for a CONFIDENTIAL client: a public client has no secret, so PKCE
    // is its only protection against an intercepted code (the authorize endpoint enforces it for
    // public clients regardless; refusing here keeps the stored setting truthful too). Admin-only
    // with a recorded reason, like refresh rotation above.
    async setOAuthClientPkceRequired(oauthClientId: string, pkceRequired: boolean) {
        const client = await prisma.oAuthClient.findUnique({ where: { id: oauthClientId } });

        if (!client) {
            throw new AppError(404, "client_not_found", "OAuth client not found");
        }

        if (!pkceRequired && client.clientType !== "CONFIDENTIAL") {
            throw new AppError(400, "validation_error", "PKCE cannot be turned off for a public client");
        }

        return prisma.oAuthClient.update({ where: { id: oauthClientId }, data: { pkceRequired } });
    },

    async deleteOAuthClient(oauthClientId: string) {
        return prisma.oAuthClient.delete({ where: { id: oauthClientId } });
    },
};
