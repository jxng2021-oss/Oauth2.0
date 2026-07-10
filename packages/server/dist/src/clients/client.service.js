import bcrypt from "bcrypt";
import crypto from "crypto";
import { clientRepository } from "./client.repository";
import { AppError } from "../middleware/error.middleware";
const SECRET_ROUNDS = 12;
const ALLOWED_SCOPES = [
    "openid",
    "profile",
    "email",
    "phone",
    "address",
    "offline_access",
    "read",
    "write",
];
const ALLOWED_SIGN_IN_METHODS = ["email", "phone", "username", "google", "github"];
function validateSignInMethods(signInMethods) {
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
export const clientService = {
    // Register new client
    async register(ownerId, workspaceId, data) {
        // Validate scopes
        const requestedScopes = data.allowedScopes.split(" ").filter(Boolean);
        const invalidScopes = requestedScopes.filter((s) => !ALLOWED_SCOPES.includes(s));
        if (invalidScopes.length > 0) {
            throw new AppError(400, "invalid_scope", `Invalid scopes: ${invalidScopes.join(", ")}`);
        }
        // Validate redirect URIs
        for (const uri of data.redirectUris) {
            try {
                new URL(uri);
            }
            catch (err) {
                throw new AppError(400, "invalid_redirect_uri", `Invalid redirect URI: ${uri}`);
            }
        }
        if (data.redirectUris.length === 0) {
            throw new AppError(400, "invalid_redirect_uri", "At least one redirect URI is required");
        }
        const signInMethods = validateSignInMethods(data.signInMethods ?? "email");
        let rawSecret;
        let clientSecretHash;
        if (data.clientType === "CONFIDENTIAL") {
            rawSecret = crypto.randomBytes(32).toString("hex");
            clientSecretHash = await bcrypt.hash(rawSecret, SECRET_ROUNDS);
        }
        const client = await clientRepository.create({
            name: data.name,
            description: data.description,
            logoUri: data.logoUri,
            websiteUri: data.websiteUri,
            clientType: data.clientType,
            allowedScopes: data.allowedScopes,
            signInMethods,
            appearance: data.appearance ?? "light",
            ownerId,
            workspaceId,
            clientSecretHash,
            redirectUris: data.redirectUris,
        });
        return { client, rawSecret };
    },
    validateSignInMethods,
    // Rotate client secret
    async rotateSecret(clientId, userId) {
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
    // protocol's public OAuth client_id, not our internal row id.
    async validateCredentials(clientId, clientSecret) {
        const client = await clientRepository.findByPublicClientId(clientId);
        if (!client || !client.isActive) {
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
    validateRedirectUri(client, redirectUri) {
        const registered = client.redirectUris.map((r) => r.redirectUri);
        if (!registered.includes(redirectUri)) {
            throw new AppError(400, "invalid_redirect_uri", "Redirect URI not registered for this client");
        }
    },
    // Strip secret from response
    sanitize(client) {
        const { clientSecretHash, ...safe } = client;
        return safe;
    }
};
