import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { applicationService } from "./application.service.js";
import { applicationRepository } from "./application.repository.js";
import { clientService } from "../clients/client.service.js";
import { clientRepository } from "../clients/client.repository.js";
import { AppError } from "../middleware/error.middleware.js";
import { auditService } from "../audit/audit.service.js";
import { webhookService } from "../webhooks/webhooks.service.js";
import { tokenService } from "../token/index.js";
import { CLIENT_RETENTION_DAYS } from "../clients/client.constants.js";
import { clientOAuthProviderService, SUPPORTED_OAUTH_PROVIDERS } from "../clients/client-oauth-provider.service.js";
import { permissionService } from "../admin-rbac/permission.service.js";

const registerApplicationSchema = z.object({
    name: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
    logoUri: z.string().url().optional(),
    websiteUri: z.string().url().optional(),
    signInMethods: z.string().min(1).optional(),
    appearance: z.enum(["light", "dark"]).optional(),
    // The default OAuth client, created in the same call — see decision #5 in the
    // Application <-> OAuthClient split plan. Both scopes and redirect URIs are optional here
    // (unlike createOAuthClientSchema below) — a dev can finish them later from the OAuth
    // Clients page; the client just can't complete a real login until they're added.
    clientType: z.enum(["PUBLIC", "CONFIDENTIAL"]),
    // Optional — defaults to "web" downstream (application.service.ts::register) if the
    // developer skips this and just wants to get started quickly.
    platform: z.enum(["web", "ios", "android", "desktop", "other"]).optional(),
    allowedScopes: z.string().optional(),
    redirectUris: z.array(z.string()).optional(),
    oauthProviders: z
        .array(
            z.object({
                provider: z.enum(SUPPORTED_OAUTH_PROVIDERS),
                providerClientId: z.string().min(1),
                providerClientSecret: z.string().min(1),
            })
        )
        .optional(),
});

const updateApplicationSchema = z.object({
    name: z.string().min(1).max(100).optional(),
    description: z.string().max(500).optional(),
    logoUri: z.string().url().optional(),
    websiteUri: z.string().url().optional(),
    signInMethods: z.string().min(1).optional(),
    appearance: z.enum(["light", "dark"]).optional(),
    mfaEnabled: z.boolean().optional(),
    mfaPolicy: z.enum(["OPTIONAL", "REQUIRED"]).optional(),
    passkeysEnabled: z.boolean().optional(),
    passkeysPolicy: z.enum(["OPTIONAL", "REQUIRED"]).optional(),
});

const SECURITY_POLICY_FIELDS = ["mfaEnabled", "mfaPolicy", "passkeysEnabled", "passkeysPolicy"] as const;

const createOAuthClientSchema = z.object({
    name: z.string().min(1).max(100),
    platform: z.enum(["web", "ios", "android", "desktop", "other"]),
    clientType: z.enum(["PUBLIC", "CONFIDENTIAL"]),
    allowedScopes: z.string().min(1),
    redirectUris: z.array(z.string()).min(1),
});

export const applicationController = {
    // Register — creates an Application (the project) and its default "Web" OAuthClient
    // together. Additional OAuth clients (iOS, Android, ...) are added afterward via
    // POST /applications/:id/oauth-clients.
    async register(req: Request, res: Response, next: NextFunction) {
        try {
            const body = registerApplicationSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const { oauthProviders, ...appData } = body.data;

            // Only rejects orphaned credentials (supplied for a provider that isn't an enabled
            // sign-in method) — a sign-in method with no credentials yet is fine, the app is
            // just flagged incomplete (see missingOAuthProviders in the response) until they're
            // added.
            clientOAuthProviderService.validate(appData.signInMethods ?? "email", oauthProviders ?? []);

            const { application, defaultClient, rawSecret } = await applicationService.register(
                req.user!.id,
                req.workspaceId!,
                appData
            );

            if (oauthProviders && oauthProviders.length > 0) {
                await clientOAuthProviderService.createForClient(application.id, oauthProviders);
            }

            const oauthProviderCallbacks = await clientOAuthProviderService.listForClient(application.id);

            await auditService.logApplicationCreated(req.user!.id, application.id, req.ip, req.get("User-Agent"));
            webhookService.deliverEventForClient("application.created", defaultClient.id, {
                applicationId: application.id,
                name: application.name,
            });

            res.status(201).json({
                application,
                defaultClient: clientService.sanitize(defaultClient),
                ...(rawSecret && { clientSecret: rawSecret }),
                oauthProviders: oauthProviderCallbacks,
                missingOAuthProviders: clientOAuthProviderService.getMissingOAuthProviders(
                    application.signInMethods,
                    oauthProviderCallbacks.map((p) => p.provider)
                ),
            });
        } catch (err) {
            next(err);
        }
    },

    // List own applications — lean projection, see ApplicationSummary. The detail page
    // (getOne below) fetches the rest once a specific application is opened.
    async listMine(req: Request, res: Response, next: NextFunction) {
        try {
            const applications = await applicationRepository.findAllByOwnerSummary(req.user!.id, req.workspaceId!);
            res.json(applications);
        } catch (err) {
            next(err);
        }
    },

    async getOne(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;

            const application = await applicationRepository.findById(applicationId);

            if (!application) {
                throw new AppError(404, "application_not_found", "Application not found");
            }

            const isOwner = application.ownerId === req.user!.id;
            const isAdmin = isOwner || (await permissionService.isInternalAdmin(req.user!.id));

            if (!isOwner && !isAdmin) {
                throw new AppError(403, "forbidden", "Access denied");
            }

            res.json(applicationService.sanitize(application));
        } catch (err) {
            next(err);
        }
    },

    // Update — Application-only fields (name/description/logo/websiteUri/signInMethods/
    // appearance/mfaEnabled/passkeysEnabled). Client credentials/scopes/redirect URIs live on
    // the OAuth Client resource now (see clients/client.controller.ts).
    async update(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;

            const body = updateApplicationSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const before = await applicationRepository.findById(applicationId);
            const updated = await applicationService.update(applicationId, req.user!.id, body.data);
            await auditService.logApplicationUpdated(req.user!.id, applicationId, req.ip, req.get("User-Agent"));

            // Separately, filterably audit-logged whenever the MFA/Passkey enable flag or
            // policy actually changed — never fired just because update() was called with those
            // keys unchanged (e.g. a General-section save that doesn't touch security fields).
            const changes: Record<string, { from: unknown; to: unknown }> = {};
            for (const field of SECURITY_POLICY_FIELDS) {
                if (before && before[field] !== updated[field]) {
                    changes[field] = { from: before[field], to: updated[field] };
                }
            }
            if (Object.keys(changes).length > 0) {
                await auditService.logApplicationSecurityPolicyUpdated(
                    req.user!.id,
                    applicationId,
                    changes,
                    req.ip,
                    req.get("User-Agent")
                );
            }

            webhookService.deliverEventForApplication("application.updated", applicationId, {
                applicationId,
                name: updated.name,
            });
            res.json(applicationService.sanitize(updated));
        } catch (err) {
            next(err);
        }
    },

    // Deactivate — blocks every OAuth client under this application (see
    // authorize.validator.ts / client.service.ts::validateCredentials's isActive check).
    async deactivate(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;

            const application = await applicationRepository.findById(applicationId);

            if (!application) {
                throw new AppError(404, "application_not_found", "Application not found");
            }

            const isOwner = application.ownerId === req.user!.id;
            const isAdmin = isOwner || (await permissionService.isInternalAdmin(req.user!.id));

            if (!isOwner && !isAdmin) {
                throw new AppError(403, "forbidden", "Access denied");
            }

            if (!application.isActive) {
                throw new AppError(400, "already_deactivated", "Application is already deactivated");
            }

            const clients = await clientRepository.findAllByApplication(applicationId);

            await applicationRepository.deactivate(applicationId);
            await Promise.all(clients.map((c) => tokenService.revokeAllTokensForClient(c.id)));
            await auditService.logApplicationDeleted(req.user!.id, applicationId, req.ip, req.get("User-Agent"));
            webhookService.deliverEventForApplication("application.deleted", applicationId, { applicationId });
            res.json({ message: "Application deactivated successfully" });
        } catch (err) {
            next(err);
        }
    },

    // Permanently deletes an application right now, skipping the rest of the retention
    // window — only allowed once already deactivated.
    async permanentlyDelete(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;

            const application = await applicationRepository.findById(applicationId);

            if (!application) {
                throw new AppError(404, "application_not_found", "Application not found");
            }

            const isOwner = application.ownerId === req.user!.id;
            const isAdmin = isOwner || (await permissionService.isInternalAdmin(req.user!.id));

            if (!isOwner && !isAdmin) {
                throw new AppError(403, "forbidden", "Access denied");
            }

            if (application.isActive) {
                throw new AppError(
                    400,
                    "not_deactivated",
                    "Deactivate this application before deleting it permanently"
                );
            }

            // Logged before purging — purgeOne nulls out the application/oauthClient
            // reference on every audit log referencing it (including this one), by design.
            await auditService.logApplicationDeleted(req.user!.id, applicationId, req.ip, req.get("User-Agent"));
            await applicationRepository.purgeOne(applicationId);

            res.json({ message: "Application permanently deleted" });
        } catch (err) {
            next(err);
        }
    },

    // Reactivate an application within the 30-day grace period before it's permanently purged.
    async activate(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;

            const application = await applicationRepository.findById(applicationId);

            if (!application) {
                throw new AppError(404, "application_not_found", "Application not found");
            }

            const isOwner = application.ownerId === req.user!.id;
            const isAdmin = isOwner || (await permissionService.isInternalAdmin(req.user!.id));

            if (!isOwner && !isAdmin) {
                throw new AppError(403, "forbidden", "Access denied");
            }

            if (application.isActive) {
                throw new AppError(400, "already_active", "Application is already active");
            }

            const deadline = new Date(
                application.deactivatedAt!.getTime() + CLIENT_RETENTION_DAYS * 24 * 60 * 60 * 1000
            );

            if (deadline <= new Date()) {
                throw new AppError(410, "retention_expired", "This application can no longer be reactivated");
            }

            await applicationRepository.activate(applicationId);
            await auditService.logApplicationUpdated(req.user!.id, applicationId, req.ip, req.get("User-Agent"));
            webhookService.deliverEventForApplication("application.updated", applicationId, { applicationId });
            res.json({ message: "Application reactivated successfully" });
        } catch (err) {
            next(err);
        }
    },

    // OAuth Clients (list + create additional platforms beyond the default "Web" one)

    async listOAuthClients(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            res.json(await clientRepository.findAllByApplication(applicationId));
        } catch (err) {
            next(err);
        }
    },

    async createOAuthClient(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;

            const body = createOAuthClientSchema.safeParse(req.body);

            if (!body.success) {
                throw new AppError(400, "validation_error", body.error.issues[0].message);
            }

            const { client, rawSecret } = await clientService.createForApplication(applicationId, body.data);

            await auditService.logApplicationUpdated(req.user!.id, applicationId, req.ip, req.get("User-Agent"));

            res.status(201).json({
                client: clientService.sanitize(client),
                ...(rawSecret && { clientSecret: rawSecret }),
            });
        } catch (err) {
            next(err);
        }
    },

    // OAuth provider (Google/GitHub "bring your own app") credentials — Application-scoped.

    async listOAuthProviders(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            res.json(await clientOAuthProviderService.listForClient(applicationId));
        } catch (err) {
            next(err);
        }
    },

    async upsertOAuthProvider(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const provider = req.params.provider as string;

            if (!SUPPORTED_OAUTH_PROVIDERS.includes(provider as never)) {
                throw new AppError(400, "invalid_provider", `Unsupported OAuth provider: ${provider}`);
            }

            const { providerClientId, providerClientSecret } = req.body as {
                providerClientId?: string;
                providerClientSecret?: string;
            };

            if (!providerClientId || !providerClientSecret) {
                throw new AppError(400, "validation_error", "providerClientId and providerClientSecret are required");
            }

            const application = await applicationRepository.findById(applicationId);
            if (!application) throw new AppError(404, "application_not_found", "Application not found");

            await clientOAuthProviderService.upsertForClient(
                applicationId,
                provider as "google" | "github",
                providerClientId,
                providerClientSecret
            );

            // Configuring a provider's credentials is what "adds" it as a sign-in method —
            // there's no separate enable toggle.
            const methods = new Set((application.signInMethods ?? "email").split(" ").filter(Boolean));
            if (!methods.has(provider)) {
                methods.add(provider);
                await applicationRepository.update(applicationId, { signInMethods: Array.from(methods).join(" ") });
            }

            await auditService.logApplicationUpdated(req.user!.id, applicationId, req.ip, req.get("User-Agent"));

            res.json(await clientOAuthProviderService.listForClient(applicationId));
        } catch (err) {
            next(err);
        }
    },

    // Admin: list all applications
    async listAll(req: Request, res: Response, next: NextFunction) {
        try {
            res.json(await applicationRepository.findAll());
        } catch (err) {
            next(err);
        }
    },

    async removeOAuthProvider(req: Request, res: Response, next: NextFunction) {
        try {
            const applicationId = req.params.id as string;
            const provider = req.params.provider as string;

            if (!SUPPORTED_OAUTH_PROVIDERS.includes(provider as never)) {
                throw new AppError(400, "invalid_provider", `Unsupported OAuth provider: ${provider}`);
            }

            const application = await applicationRepository.findById(applicationId);
            if (!application) throw new AppError(404, "application_not_found", "Application not found");

            await clientOAuthProviderService.removeForClient(applicationId, provider as "google" | "github");

            // Removing a provider's credentials disables it as a sign-in method too — never
            // leave signInMethods empty, fall back to email.
            const methods = new Set((application.signInMethods ?? "email").split(" ").filter(Boolean));
            if (methods.delete(provider)) {
                const updated = methods.size > 0 ? Array.from(methods).join(" ") : "email";
                await applicationRepository.update(applicationId, { signInMethods: updated });
            }

            await auditService.logApplicationUpdated(req.user!.id, applicationId, req.ip, req.get("User-Agent"));

            res.json({ message: "Provider credentials removed" });
        } catch (err) {
            next(err);
        }
    },
};
