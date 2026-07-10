import type { Request, Response, NextFunction } from "express"
import { clientService } from "./client.service"
import { clientRepository } from "./client.repository"
import { AppError } from "../middleware/error.middleware"
import { auditService } from "../audit/audit.service"
import { webhookService } from "../webhooks/webhooks.service"
import { tokenService } from "../token"
import { z } from "zod"
import { CLIENT_RETENTION_DAYS } from "./client.constants"
import { clientOAuthProviderService, SUPPORTED_OAUTH_PROVIDERS } from "./client-oauth-provider.service"

const registerClientSchema = z.object({
    name: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
    logoUri: z.string().url().optional(),
    websiteUri: z.string().url().optional(),
    clientType: z.enum(["PUBLIC", "CONFIDENTIAL"]),
    allowedScopes: z.string().min(1),
    signInMethods: z.string().min(1).optional(),
    appearance: z.enum(["light", "dark", "blue", "green", "grey"]).optional(),
    redirectUris: z.array(z.string()).min(1),
    oauthProviders: z.array(z.object({
        provider: z.enum(SUPPORTED_OAUTH_PROVIDERS),
        providerClientId: z.string().min(1),
        providerClientSecret: z.string().min(1),
    })).optional(),
});

const updateClientSchema = z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    logoUri: z.string().url().optional(),
    websiteUri: z.string().url().optional(),
    allowedScopes: z.string().optional(),
    signInMethods: z.string().min(1).optional(),
    appearance: z.enum(["light", "dark", "blue", "green", "grey"]).optional(),
    mfaEnabled: z.boolean().optional(),
    redirectUris: z.array(z.string()).optional(),
});

export const clientController = {

    // Register — creates an Application (the project) and its one OAuthClient (the actual
    // OAuth-protocol credentials) together. `client.id` in every response below is the
    // OAuthClient's id, `client.applicationId` is the owning project's id.
    async register(req: Request, res: Response, next: NextFunction) {
        try {
            const body = registerClientSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const { oauthProviders, ...clientData } = body.data;

            // Validate before writing anything — a dev client claiming "google" as a sign-in
            // method without supplying Google app credentials (or vice versa) is rejected here.
            clientOAuthProviderService.validate(clientData.signInMethods ?? "email", oauthProviders ?? []);

            const { client, rawSecret } = await clientService.register(req.user!.id, req.workspaceId!, clientData);

            if (oauthProviders && oauthProviders.length > 0) {
                await clientOAuthProviderService.createForClient(client.applicationId, oauthProviders);
            }

            const oauthProviderCallbacks = await clientOAuthProviderService.listForClient(client.applicationId);

            await auditService.logApplicationCreated(req.user!.id, client.applicationId, req.ip, req.get("User-Agent"));
            webhookService.deliverEventForClient("application.created", client.id, { clientId: client.id, name: client.name });

            res.status(201).json({
                client: clientService.sanitize(client),
                ...(rawSecret && { clientSecret: rawSecret }),
                oauthProviders: oauthProviderCallbacks,
            });
        } catch (err) {
            next(err);
        }
    },

    // List own applications — lean projection, see ClientSummary. The detail page
    // (getOne below) fetches the rest once a specific application is opened.
    async listMine(req: Request, res: Response, next: NextFunction) {
        try {

            const clients = await clientRepository.findAllByOwnerSummary(req.user!.id, req.workspaceId!);
            res.json(clients);
        } catch (err) {
            next(err);
        }
    },

    // Get a single client
    async getOne(req: Request, res: Response, next: NextFunction) {
        try {
            const clientId = req.params.id as string;

            const client = await clientRepository.findByClientId(clientId);

            if (!client) {
                throw new AppError(404, "client_not_found", "Client not found");
            }

            const isOwner = client.ownerId === req.user!.id;
            const isAdmin = req.user!.role === "ADMIN";

            if (!isOwner && !isAdmin) {
                throw new AppError(403, "forbidden", "Access denied");
            }

            res.json(clientService.sanitize(client));
        } catch (err) {
            next(err);
        }
    },

    // Update client
    async update(req: Request, res: Response, next: NextFunction) {
        try {
            const clientId = req.params.id as string;

            const client = await clientRepository.findByClientId(clientId);

            if (!client) {
                throw new AppError(404, "invalid_client_id", "Invalid client ID");
            }

            const body = updateClientSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const isOwner = await clientRepository.isOwner(clientId, req.user!.id);

            if (!isOwner) {
                throw new AppError(403, "forbidden", "You do not own this client");
            }

            const data = {
                ...body.data,
                ...(body.data.signInMethods !== undefined && {
                    signInMethods: clientService.validateSignInMethods(body.data.signInMethods),
                }),
            };

            const updated = await clientRepository.update(clientId, data);
            await auditService.logApplicationUpdated(req.user!.id, updated.applicationId, req.ip, req.get("User-Agent"));
            webhookService.deliverEventForClient("application.updated", clientId, { clientId, name: updated.name });
            res.json(clientService.sanitize(updated));
        } catch (err) {
            next(err);
        }
    },

    // Rotate secret
    async rotateSecret(req: Request, res: Response, next: NextFunction) {
        try {
            const clientId = req.params.id as string;

            const clientExists = await clientRepository.findByClientId(clientId);

            if (!clientExists) {
                throw new AppError(404, "client_not_found", "Client not found");
            }

            const { rawSecret, client } = await clientService.rotateSecret(clientId, req.user!.id);

            await auditService.logOAuthClientSecretRotated(req.user!.id, clientId, req.ip, req.get("User-Agent"));

            res.json({
                message: "Client secret rotated successfully",
                clientSecret: rawSecret,  // Only shown once!
                client: clientService.sanitize(client),
            });
        } catch (err) {
            next(err);
        }
    },

    // Deactivate
    async deactivate(req: Request, res: Response, next: NextFunction) {

        try {

            const clientId = req.params.id as string;

            const client = await clientRepository.findByClientId(clientId);

            if (!client) {
                throw new AppError(404, "client_not_found", "Client not found");
            }

            const isOwner = await clientRepository.isOwner(clientId, req.user!.id);
            const isAdmin = req.user!.role === "ADMIN"

            if (!isOwner && !isAdmin) {
                throw new AppError(403, "forbidden", "Access denied");
            }

            if (!client.isActive) {
                throw new AppError(400, "already_deactivated", "Client is already deactivated");
            }

            await clientRepository.deactivate(clientId);
            await tokenService.revokeAllTokensForClient(clientId);
            await auditService.logApplicationDeleted(req.user!.id, client.applicationId, req.ip, req.get("User-Agent"));
            webhookService.deliverEventForClient("application.deleted", clientId, { clientId });
            res.json({ message: "Client deactivated successfully" });
        }catch (err) {
            next(err);
        }
    },

    // Permanently deletes a client right now, skipping the rest of the retention window —
    // only allowed once it's already been deactivated (deactivate() is what revokes tokens
    // and disables it; this just removes it outright instead of waiting out the countdown).
    async permanentlyDelete(req: Request, res: Response, next: NextFunction) {

        try {

            const clientId = req.params.id as string;

            const client = await clientRepository.findByClientId(clientId);

            if (!client) {
                throw new AppError(404, "client_not_found", "Client not found");
            }

            const isOwner = await clientRepository.isOwner(clientId, req.user!.id);
            const isAdmin = req.user!.role === "ADMIN";

            if (!isOwner && !isAdmin) {
                throw new AppError(403, "forbidden", "Access denied");
            }

            if (client.isActive) {
                throw new AppError(400, "not_deactivated", "Deactivate this client before deleting it permanently");
            }

            // Logged before purging — purgeOne nulls out the application/oauthClient reference
            // on every audit log referencing this client (including the one we're about to
            // write), by design.
            await auditService.logApplicationDeleted(req.user!.id, client.applicationId, req.ip, req.get("User-Agent"));
            await clientRepository.purgeOne(clientId);

            res.json({ message: "Client permanently deleted" });
        } catch (err) {
            next(err);
        }
    },

    // Reactivate a client within the 30-day grace period before it's permanently purged
    async activate(req: Request, res: Response, next: NextFunction) {

        try {

            const clientId = req.params.id as string;

            const client = await clientRepository.findByClientId(clientId);

            if (!client) {
                throw new AppError(404, "client_not_found", "Client not found");
            }

            const isOwner = await clientRepository.isOwner(clientId, req.user!.id);
            const isAdmin = req.user!.role === "ADMIN";

            if (!isOwner && !isAdmin) {
                throw new AppError(403, "forbidden", "Access denied");
            }

            if (client.isActive) {
                throw new AppError(400, "already_active", "Client is already active");
            }

            const deadline = new Date(client.deactivatedAt!.getTime() + CLIENT_RETENTION_DAYS * 24 * 60 * 60 * 1000);

            if (deadline <= new Date()) {
                throw new AppError(410, "retention_expired", "This client can no longer be reactivated");
            }

            await clientRepository.activate(clientId);
            await auditService.logApplicationUpdated(req.user!.id, client.applicationId, req.ip, req.get("User-Agent"));
            webhookService.deliverEventForClient("application.updated", clientId, { clientId });
            res.json({ message: "Client reactivated successfully" });
        } catch (err) {
            next(err);
        }
    },

    // Admin: list all
    async listAll(req: Request, res: Response, next: NextFunction) {

        try {

            const clients = await clientRepository.findAll();
            res.json(clients.map(clientService.sanitize));
        } catch (err) {
            next(err);
        }
    },

    // List a client's configured social-provider credentials (client_id + callback URL only — never the secret)
    async listOAuthProviders(req: Request, res: Response, next: NextFunction) {

        try {

            const clientId = req.params.id as string;

            const isOwner = await clientRepository.isOwner(clientId, req.user!.id);
            const isAdmin = req.user!.role === "ADMIN";

            if (!isOwner && !isAdmin) {
                throw new AppError(403, "forbidden", "Access denied");
            }

            const client = await clientRepository.findByClientId(clientId);
            if (!client) throw new AppError(404, "client_not_found", "Client not found");

            res.json(await clientOAuthProviderService.listForClient(client.applicationId));
        } catch (err) {
            next(err);
        }
    },

    // Add or replace one provider's credentials for a client
    async upsertOAuthProvider(req: Request, res: Response, next: NextFunction) {

        try {

            const clientId = req.params.id as string;
            const provider = req.params.provider as string;

            if (!SUPPORTED_OAUTH_PROVIDERS.includes(provider as never)) {
                throw new AppError(400, "invalid_provider", `Unsupported OAuth provider: ${provider}`);
            }

            const isOwner = await clientRepository.isOwner(clientId, req.user!.id);

            if (!isOwner) {
                throw new AppError(403, "forbidden", "You do not own this client");
            }

            const { providerClientId, providerClientSecret } = req.body as { providerClientId?: string; providerClientSecret?: string };

            if (!providerClientId || !providerClientSecret) {
                throw new AppError(400, "validation_error", "providerClientId and providerClientSecret are required");
            }

            const client = await clientRepository.findByClientId(clientId);
            if (!client) throw new AppError(404, "client_not_found", "Client not found");

            await clientOAuthProviderService.upsertForClient(client.applicationId, provider as "google" | "github", providerClientId, providerClientSecret);

            // Configuring a provider's credentials is what "adds" it as a sign-in method —
            // there's no separate enable toggle.
            const methods = new Set((client.signInMethods ?? "email").split(" ").filter(Boolean));
            if (!methods.has(provider)) {
                methods.add(provider);
                await clientRepository.update(clientId, { signInMethods: Array.from(methods).join(" ") });
            }

            await auditService.logApplicationUpdated(req.user!.id, client.applicationId, req.ip, req.get("User-Agent"));

            res.json(await clientOAuthProviderService.listForClient(client.applicationId));
        } catch (err) {
            next(err);
        }
    },

    // Remove one provider's stored credentials for a client
    async removeOAuthProvider(req: Request, res: Response, next: NextFunction) {

        try {

            const clientId = req.params.id as string;
            const provider = req.params.provider as string;

            if (!SUPPORTED_OAUTH_PROVIDERS.includes(provider as never)) {
                throw new AppError(400, "invalid_provider", `Unsupported OAuth provider: ${provider}`);
            }

            const isOwner = await clientRepository.isOwner(clientId, req.user!.id);

            if (!isOwner) {
                throw new AppError(403, "forbidden", "You do not own this client");
            }

            const client = await clientRepository.findByClientId(clientId);
            if (!client) throw new AppError(404, "client_not_found", "Client not found");

            await clientOAuthProviderService.removeForClient(client.applicationId, provider as "google" | "github");

            // Removing a provider's credentials disables it as a sign-in method too — never
            // leave signInMethods empty, fall back to email.
            const methods = new Set((client.signInMethods ?? "email").split(" ").filter(Boolean));
            if (methods.delete(provider)) {
                const updated = methods.size > 0 ? Array.from(methods).join(" ") : "email";
                await clientRepository.update(clientId, { signInMethods: updated });
            }

            await auditService.logApplicationUpdated(req.user!.id, client.applicationId, req.ip, req.get("User-Agent"));

            res.json({ message: "Provider credentials removed" });
        } catch (err) {
            next(err);
        }
    },
}
