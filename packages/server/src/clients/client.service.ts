import bcrypt from "bcrypt"
import crypto from "crypto"
import { clientRepository } from "./client.repository.js"
import { AppError } from "../middleware/error.middleware.js"
import type { OAuthClientWithApplication } from "./client.repository.js"

const SECRET_ROUNDS = 12;

export const ALLOWED_SCOPES = [
    "openid",
    "profile",
    "email",
    "phone",
    "address",
    "offline_access",
    "read",
    "write",
];

export const ALLOWED_PLATFORMS = ["web", "ios", "android", "desktop", "other"];

export function validateScopes(allowedScopes: string): void {
    const requestedScopes = allowedScopes.split(" ").filter(Boolean);
    const invalidScopes = requestedScopes.filter((s) => !ALLOWED_SCOPES.includes(s));

    if (invalidScopes.length > 0) {
        throw new AppError(400, "invalid_scope", `Invalid scopes: ${invalidScopes.join(", ")}`);
    }
}

export function validateRedirectUris(redirectUris: string[]): void {
    for (const uri of redirectUris) {
        try {
            new URL(uri);
        } catch {
            throw new AppError(400, "invalid_redirect_uri", `Invalid redirect URI: ${uri}`);
        }
    }

    if (redirectUris.length === 0) {
        throw new AppError(400, "invalid_redirect_uri", "At least one redirect URI is required");
    }
}

export function validatePlatform(platform: string): void {
    if (!ALLOWED_PLATFORMS.includes(platform)) {
        throw new AppError(400, "invalid_platform", `Invalid platform: ${platform}`);
    }
}

// Builds the clientSecretHash (CONFIDENTIAL only) + returns the raw secret to show once.
// Shared by application.service.ts (the app's default client) and this module's own
// createForApplication (additional OAuth clients).
export async function buildSecret(clientType: "PUBLIC" | "CONFIDENTIAL"): Promise<{ rawSecret?: string; clientSecretHash?: string }> {
    if (clientType !== "CONFIDENTIAL") return {};
    const rawSecret = crypto.randomBytes(32).toString("hex");
    const clientSecretHash = await bcrypt.hash(rawSecret, SECRET_ROUNDS);
    return { rawSecret, clientSecretHash };
}

export const clientService = {

    // Add an additional OAuth Client (e.g. iOS, after the app already has a default Web
    // client) under an existing Application — the "+ Create OAuth Client" action.
    async createForApplication(
        applicationId: string,
        data: {
            name: string;
            platform: string;
            clientType: "PUBLIC" | "CONFIDENTIAL";
            allowedScopes: string;
            redirectUris: string[];
        }
    ): Promise<{ client: OAuthClientWithApplication; rawSecret?: string }> {

        validateScopes(data.allowedScopes);
        validateRedirectUris(data.redirectUris);
        validatePlatform(data.platform);

        const { rawSecret, clientSecretHash } = await buildSecret(data.clientType);

        const client = await clientRepository.create({
            applicationId,
            name: data.name,
            platform: data.platform,
            clientType: data.clientType,
            allowedScopes: data.allowedScopes,
            clientSecretHash,
            redirectUris: data.redirectUris,
        });

        return { client, rawSecret };
    },

    // Rotate client secret
    async rotateSecret(
        clientId: string,
        userId: string
    ): Promise<{ rawSecret: string; client: OAuthClientWithApplication }> {

        const isOwner = await clientRepository.isOwner(clientId, userId);

        if (!isOwner) {
            throw new AppError(403, "forbidden", "You do not own this client");
        }

        const client = await clientRepository.findByClientId(clientId);

        if (!client) {
            throw new AppError(404, "client_not_found", "Client not found");
        }

        if (client.clientType === "PUBLIC") {
            throw new AppError(400, "invalid_operation", "Public clients do not have secrets");
        }

        const rawSecret = crypto.randomBytes(32).toString("hex");
        const secretHash = await bcrypt.hash(rawSecret, SECRET_ROUNDS);

        await clientRepository.updateSecret(clientId, secretHash);

        return { rawSecret, client };
    },

    // Validate client credentials (used during token exchange). clientId here is the wire
    // protocol's public OAuth client_id, not our internal row id. A client is usable only if
    // it's individually enabled AND its owning Application hasn't been deactivated — a
    // deactivated Application blocks every one of its clients even if a given client's own
    // `enabled` flag is still true.
    async validateCredentials(
        clientId: string,
        clientSecret: string
    ): Promise<OAuthClientWithApplication> {

        const client = await clientRepository.findByPublicClientId(clientId);

        if (!client || !client.enabled || !client.application.isActive) {
            throw new AppError(401, "invalid_client", "Client not found or inactive");
        }

        if (client.clientType === "CONFIDENTIAL") {
            if (!client.clientSecretHash) {
                throw new AppError(500, "system_error", "Client secret not configured");
            }

            const match = await bcrypt.compare(clientSecret, client.clientSecretHash);

            if (!match) {
                throw new AppError(401, "invalid_client", "Invalid client credentials");
            }
        }

        return client;
    },

    // Validate redirect URI
    validateRedirectUri(
        client: OAuthClientWithApplication,
        redirectUri: string
    ): void {
        const registered = client.redirectUris.map((r) => r.redirectUri);

        if (!registered.includes(redirectUri)) {
            throw new AppError(400, "invalid_redirect_uri", "Redirect URI not registered for this client");
        }
    },

    // Strip secret from response
    sanitize(client: OAuthClientWithApplication) {
        const { clientSecretHash, ...safe } = client;
        return safe;
    }
}
