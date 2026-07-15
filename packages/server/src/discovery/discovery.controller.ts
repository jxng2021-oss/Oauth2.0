import type { Request, Response } from "express";
import { env } from "../lib/env.js";
import { clientRepository } from "../clients/client.repository.js";

export const discoveryController = {

    async getConfiguration(req: Request, res: Response) {

        const issuer = env.AUTH_SERVER_URL;
        const publicClientId = req.query.client_id as string | undefined;

        // ?client_id=... on the discovery request is the wire-protocol public OAuth client_id,
        // but /clients/:id/keys/... routes key off the internal OAuthClient row id — resolve
        // one to the other before building jwks_uri.
        const client = publicClientId ? await clientRepository.findByPublicClientId(publicClientId) : null;

        res.json({
            issuer,
            authorization_endpoint: `${issuer}/oauth/authorize`,
            token_endpoint: `${issuer}/oauth/token`,
            userinfo_endpoint: `${issuer}/oauth/userinfo`,
            // Signing keys are per-application now, so jwks_uri is scoped to whichever
            // client_id the caller passes (?client_id=... on the discovery request) —
            // omitted for callers that don't know their client_id yet, or whose client_id
            // doesn't resolve to a real OAuth client.
            ...(client && { jwks_uri: `${issuer}/clients/${client.id}/keys/.well-known/jwks.json` }),
            // Surfaced only when true, mirroring the console's per-application Security toggles —
            // lets the SDK's userInfo() helper decide whether mfaEnabled/passkeysEnabled belong
            // in its response without a separate client-config round trip.
            ...(client?.application.mfaEnabled && { mfa_enabled: true }),
            ...(client?.application.passkeysEnabled && { passkeys_enabled: true }),
            revocation_endpoint: `${issuer}/oauth/revoke`,
            response_types_supported: ["code"],
            subject_types_supported: ["public"],
            id_token_signing_alg_values_supported: ["RS256"],
            scopes_supported: ["openid", "profile", "email", "phone", "address", "offline_access", "read", "write"],
            token_endpoint_auth_methods_supported: ["client_secret_post", "none"],
            code_challenge_methods_supported: ["S256"],
            grant_types_supported: ["authorization_code", "refresh_token"],
        });
    },
};
