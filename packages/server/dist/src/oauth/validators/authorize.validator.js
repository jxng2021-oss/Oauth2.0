import { AppError } from "../../middleware/error.middleware.js";
import { clientRepository } from "../../clients/client.repository.js";
import { clientService } from "../../clients/client.service.js";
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
export const authorizeValidator = {
    async validate(query) {
        const { client_id, redirect_uri, response_type, state, code_challenge, code_challenge_method, scope, nonce, } = query;
        // Required params
        if (!client_id || !redirect_uri || !response_type || !state || !code_challenge || !code_challenge_method || !scope || !nonce) {
            throw new AppError(400, "invalid_request", "Missing required authorization parameters");
        }
        if (response_type !== "code") {
            throw new AppError(400, "unsupported_response_type", "Only 'code' response type is supported");
        }
        if (code_challenge_method !== "S256") {
            throw new AppError(400, "invalid_request", "Only S256 PKCE method is supported");
        }
        // Validate scopes
        const requestedScopes = scope.split(" ");
        const invalidScopes = requestedScopes.filter((s) => !SUPPORTED_SCOPES.includes(s));
        if (invalidScopes.length > 0) {
            throw new AppError(400, "invalid_scope", `Unsupported scopes: ${invalidScopes.join(", ")}`);
        }
        // Validate client exists and is active — client_id here is the public OAuth
        // client_id a developer embeds in their app, not our internal row id.
        const client = await clientRepository.findByPublicClientId(client_id);
        // A client is usable only if it's individually enabled AND its owning Application
        // hasn't been deactivated — a deactivated Application blocks every one of its clients
        // even if a given client's own `enabled` flag is still true.
        if (!client || !client.enabled || !client.application.isActive) {
            throw new AppError(401, "invalid_client", "Client not found or inactive");
        }
        // Validate redirect URI
        clientService.validateRedirectUri(client, redirect_uri);
        return {
            client_id: client_id,
            redirect_uri: redirect_uri,
            response_type: response_type,
            state: state,
            code_challenge: code_challenge,
            code_challenge_method: code_challenge_method,
            scope: scope,
            nonce: nonce,
            client,
        };
    }
};
