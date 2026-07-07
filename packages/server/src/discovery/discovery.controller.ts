import type { Request, Response } from "express";
import { env } from "../lib/env";

export const discoveryController = {

    getConfiguration(req: Request, res: Response) {

        const issuer = env.AUTH_SERVER_URL;
        const clientId = req.query.client_id as string | undefined;

        res.json({
            issuer,
            authorization_endpoint: `${issuer}/oauth/authorize`,
            token_endpoint: `${issuer}/oauth/token`,
            userinfo_endpoint: `${issuer}/oauth/userinfo`,
            // Signing keys are per-application now, so jwks_uri is scoped to whichever
            // client_id the caller passes (?client_id=... on the discovery request) —
            // omitted for callers that don't know their client_id yet.
            ...(clientId && { jwks_uri: `${issuer}/clients/${clientId}/keys/.well-known/jwks.json` }),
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
