import { AppError } from "../../middleware/error.middleware.js";
import { clientRepository } from "../../clients/client.repository.js";
import { clientService } from "../../clients/client.service.js";
import type { OAuthClientWithApplication } from "../../clients/client.repository.js";

export interface AuthorizeParams {
    client_id: string;
    redirect_uri: string;
    response_type: string;
    state: string;
    // Null only for a CONFIDENTIAL client with pkceRequired turned off (see pkceIsRequired).
    code_challenge: string | null;
    code_challenge_method: string;
    scope: string;
    nonce: string;
}

export interface ValidatedAuthorizeParams extends AuthorizeParams {
    client: OAuthClientWithApplication;
}

const SUPPORTED_SCOPES = [
    "openid",
    "profile",
    "email",
    "phone",
    "address",
    "offline_access",
    "read",
    "write",
];

/**
 * PKCE is mandatory for every PUBLIC client, whatever its pkceRequired flag says (it has no
 * secret, so PKCE is its only protection against code interception). A CONFIDENTIAL client may be
 * exempted by an internal admin (pkceRequired = false): it authenticates at the token endpoint
 * and binds the code to the session with the OIDC nonce instead (RFC 9700 section 2.1.1).
 */
export function pkceIsRequired(client: { clientType: string; pkceRequired: boolean }): boolean {
    return client.clientType !== "CONFIDENTIAL" || client.pkceRequired;
}

export const authorizeValidator = {

    async validate(query: Record<string, unknown>): Promise<ValidatedAuthorizeParams> {

        const {
            client_id,
            redirect_uri,
            response_type,
            state,
            code_challenge,
            code_challenge_method,
            scope,
            nonce,
        } = query;

        // Required params (PKCE is checked once the client is known: see pkceIsRequired)
        if (!client_id || !redirect_uri || !response_type || !state || !scope || !nonce) {
            throw new AppError(400, "invalid_request", "Missing required authorization parameters");
        }

        if (response_type !== "code") {
            throw new AppError(400, "unsupported_response_type", "Only 'code' response type is supported");
        }

        // A challenge that is sent must be valid, whether or not this client requires one.
        if ((code_challenge || code_challenge_method) && (!code_challenge || code_challenge_method !== "S256")) {
            throw new AppError(400, "invalid_request", "Only S256 PKCE method is supported");
        }

        // Validate scopes
        const requestedScopes = (scope as string).split(" ");
        const invalidScopes = requestedScopes.filter((s) => !SUPPORTED_SCOPES.includes(s));

        if (invalidScopes.length > 0) {
            throw new AppError(400, "invalid_scope", `Unsupported scopes: ${invalidScopes.join(", ")}`);
        }

        // Validate client exists and is active — client_id here is the public OAuth
        // client_id a developer embeds in their app, not our internal row id.
        const client = await clientRepository.findByPublicClientId(client_id as string);

        // A client is usable only if it's individually enabled AND its owning Application
        // hasn't been deactivated — a deactivated Application blocks every one of its clients
        // even if a given client's own `enabled` flag is still true.
        if (!client || !client.enabled || !client.application.isActive) {
            throw new AppError(401, "invalid_client", "Client not found or inactive");
        }

        // Validate redirect URI
        clientService.validateRedirectUri(client, redirect_uri as string);

        // The client may only ask for scopes it is registered for (its allowedScopes), not every
        // scope the server supports.
        const clientScopes = client.allowedScopes.split(" ");
        const notAllowed = requestedScopes.filter((s) => !clientScopes.includes(s));
        if (notAllowed.length > 0) {
            throw new AppError(400, "invalid_scope", `Scopes not allowed for this client: ${notAllowed.join(", ")}`);
        }

        if (!code_challenge && pkceIsRequired(client)) {
            throw new AppError(400, "invalid_request", "Missing required authorization parameters: code_challenge (PKCE)");
        }

        return {
            client_id: client_id as string,
            redirect_uri: redirect_uri as string,
            response_type: response_type as string,
            state: state as string,
            code_challenge: (code_challenge as string | undefined) ?? null,
            code_challenge_method: "S256",
            scope: scope as string,
            nonce: nonce as string,
            client,
        }
    }
}