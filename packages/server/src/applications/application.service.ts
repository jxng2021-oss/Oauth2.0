import { prisma } from "../lib/prisma.js";
import { applicationRepository } from "./application.repository.js";
import { AppError } from "../middleware/error.middleware.js";
import { validateScopes, validateRedirectUris, buildSecret } from "../clients/client.service.js";
import type { Application } from "../generated/prisma/client.js";
import type { OAuthClientWithApplication } from "../clients/client.repository.js";
import crypto from "crypto";

const ALLOWED_SIGN_IN_METHODS = ["email", "phone", "username", "google", "github"];

function validateSignInMethods(signInMethods: string): string {
    const methods = signInMethods.split(" ").filter(Boolean);

    if (methods.length === 0) {
        throw new AppError(400, "invalid_sign_in_methods", "At least one sign-in method is required");
    }

    const invalid = methods.filter((m) => !ALLOWED_SIGN_IN_METHODS.includes(m));

    if (invalid.length > 0) {
        throw new AppError(400, "invalid_sign_in_methods", `Invalid sign-in methods: ${invalid.join(", ")}`);
    }

    return methods.join(" ");
}

export const applicationService = {

    validateSignInMethods,

    // Creates the Application (the project) and, per the "one step to a working app" default,
    // one OAuthClient named "Web" (platform: "web") under it — atomically, since this now
    // genuinely creates two related rows instead of the old flatten-era single merged row.
    // Additional OAuth clients (iOS, Android, ...) are added afterward via
    // clientService.createForApplication under /applications/:id/oauth-clients.
    async register(
        ownerId: string,
        workspaceId: string,
        data: {
            name: string;
            description?: string;
            logoUri?: string;
            websiteUri?: string;
            signInMethods?: string;
            appearance?: string;
            clientType: "PUBLIC" | "CONFIDENTIAL";
            allowedScopes?: string;
            redirectUris?: string[];
        }
    ): Promise<{ application: Application; defaultClient: OAuthClientWithApplication; rawSecret?: string }> {

        // Both optional at creation — a client with no scopes/redirect URIs yet just can't
        // complete a real login until they're added later from the OAuth Clients page.
        // validateRedirectUris rejects an empty list (it's also used where at least one really
        // is required), so it's only called when the dev actually supplied some.
        const allowedScopes = data.allowedScopes ?? "";
        const redirectUris = data.redirectUris ?? [];

        validateScopes(allowedScopes);
        if (redirectUris.length > 0) validateRedirectUris(redirectUris);

        const signInMethods = validateSignInMethods(data.signInMethods ?? "email");
        const { rawSecret, clientSecretHash } = await buildSecret(data.clientType);

        const { application, oauthClient } = await prisma.$transaction(async (tx) => {

            const application = await tx.application.create({
                data: {
                    name: data.name,
                    description: data.description,
                    logoUri: data.logoUri,
                    websiteUri: data.websiteUri,
                    signInMethods,
                    appearance: data.appearance ?? "light",
                    ownerId,
                    workspaceId,
                },
            });

            const oauthClient = await tx.oAuthClient.create({
                data: {
                    applicationId: application.id,
                    name: "Web",
                    platform: "web",
                    clientId: crypto.randomUUID(),
                    clientType: data.clientType,
                    allowedScopes,
                    clientSecretHash,
                    grantTypes: ["AUTHORIZATION_CODE", "REFRESH_TOKEN"],
                    responseTypes: ["CODE"],
                    tokenEndpointAuthMethod: data.clientType === "CONFIDENTIAL" ? "CLIENT_SECRET_BASIC" : "NONE",
                    pkceRequired: true,
                    redirectUris: { create: redirectUris.map((uri) => ({ redirectUri: uri })) },
                },
                include: { redirectUris: true, application: true },
            });

            return { application, oauthClient };
        });

        return { application, defaultClient: oauthClient, rawSecret };
    },

    async update(
        applicationId: string,
        userId: string,
        data: {
            name?: string;
            description?: string;
            logoUri?: string;
            websiteUri?: string;
            signInMethods?: string;
            appearance?: string;
            mfaEnabled?: boolean;
            mfaPolicy?: "OPTIONAL" | "REQUIRED";
            passkeysEnabled?: boolean;
            passkeysPolicy?: "OPTIONAL" | "REQUIRED";
        }
    ): Promise<Application> {

        const isOwner = await applicationRepository.isOwner(applicationId, userId);

        if (!isOwner) {
            throw new AppError(403, "forbidden", "You do not own this application");
        }

        const payload = {
            ...data,
            ...(data.signInMethods !== undefined && { signInMethods: validateSignInMethods(data.signInMethods) }),
        };

        return applicationRepository.update(applicationId, payload);
    },

    sanitize(application: Application) {
        return application;
    },
};
