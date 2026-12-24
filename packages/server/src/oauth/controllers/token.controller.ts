import type { Request, Response, NextFunction } from "express";
import { tokenValidator } from "../validators/token.validator.js";
import { authorizationCodeService } from "../services/authorization-code.service.js";
import { clientService } from "../../clients/client.service.js";
import { tokenService } from "../../token/index.js";
import { clientRepository } from "../../clients/client.repository.js";
import type { OAuthClientWithApplication } from "../../clients/client.repository.js";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../middleware/error.middleware.js";
import { auditService } from "../../audit/audit.service.js";
import { webhookService } from "../../webhooks/webhooks.service.js";
import { metricsService } from "../../metrics/metrics.service.js";
import { pkceIsRequired } from "../validators/authorize.validator.js";

// Finding RTOK-14 / Ticket SEC-043 — a PUBLIC client (no client_secret, cannot keep one
// confidential — typically a browser SPA or native/mobile app) must not receive a refresh token
// directly in the JSON response body; unlike a CONFIDENTIAL client's own backend, there is no
// secure place for a public client to hold onto a long-lived bearer credential like this.
// Suppressing it here (rather than in token.service.ts) keeps the change scoped to the wire
// response only, per the ticket's own implementation boundary — the underlying token is still
// minted/stored exactly as before, it's just never handed to a client that has no safe way to
// keep it. Every suppression is logged/counted so any public-client integration that was
// actually relying on this can be identified during rollout rather than discovered via silent
// breakage (the ticket's own required transition-period observability).
function suppressRefreshTokenForPublicClients<T extends { refresh_token?: string }>(
    body: T,
    client: { id: string; clientType: string }
): T {
    if (client.clientType === "PUBLIC" && body.refresh_token) {
        metricsService.incrementPublicClientRefreshTokenSuppressed();
        console.warn(
            `[public-client-refresh-token-suppressed] client=${client.id} — a refresh_token was withheld from the JSON response body; this client should use the cookie-based silent-refresh mechanism instead`
        );
        const { refresh_token, ...rest } = body;
        return rest as T;
    }
    return body;
}

// Shared by both grant-type branches below. Authenticates a client at the token endpoint by
// its *registered* tokenEndpointAuthMethod (Finding OAUTH-05, Ticket SEC-008) rather than
// inferring the method from whichever of client_secret presence / clientType happened to be
// checked — a client registered client_secret_post/client_secret_basic cannot authenticate as
// none by simply omitting its secret, and a client registered none is rejected if it presents
// one (closing the previous silent no-op: clientService.validateCredentials skipped its bcrypt
// check entirely for non-CONFIDENTIAL clients, so a public client presenting *any* secret value
// was accepted without that value ever being verified).
//
// CLIENT_SECRET_BASIC and CLIENT_SECRET_POST are treated identically here: this codebase has
// never implemented `Authorization: Basic` header parsing anywhere (confirmed by an exhaustive
// search), only body-based client_secret — see client.repository.ts's create() for the
// corresponding data-correctness fix to the registration-time default. Existing rows already
// stored as CLIENT_SECRET_BASIC continue to work identically to CLIENT_SECRET_POST under this
// enforcement; no existing client is broken by this change.
//
// Does not change the underlying bcrypt verification in clientService.validateCredentials —
// this only adds the method-matching gate in front of it, per the ticket's implementation
// boundary.
async function authenticateClient(
    clientId: string,
    clientSecret: string | undefined,
    ctx: { ip?: string; userAgent?: string }
): Promise<OAuthClientWithApplication> {
    const client = await clientRepository.findByPublicClientId(clientId);

    if (!client || !client.enabled || !client.application.isActive) {
        throw new AppError(401, "invalid_client", "Client not found or inactive");
    }

    const requiresSecret = client.tokenEndpointAuthMethod !== "NONE";

    if (requiresSecret && !clientSecret) {
        auditService.logClientAuthMethodMismatch(
            client.id,
            client.tokenEndpointAuthMethod,
            "missing_secret",
            ctx.ip,
            ctx.userAgent
        );
        throw new AppError(401, "invalid_client", "This client is registered to require a client_secret");
    }

    if (!requiresSecret && clientSecret) {
        auditService.logClientAuthMethodMismatch(
            client.id,
            client.tokenEndpointAuthMethod,
            "unexpected_secret",
            ctx.ip,
            ctx.userAgent
        );
        throw new AppError(
            401,
            "invalid_client",
            "This client is registered for token_endpoint_auth_method=none and must not present a client_secret"
        );
    }

    if (requiresSecret) {
        // clientSecret is guaranteed defined here (requiresSecret && !clientSecret already
        // threw above) — delegate to the existing, untouched bcrypt-based verification.
        return clientService.validateCredentials(clientId, clientSecret as string);
    }

    return client;
}

export const tokenController = {
    async issueToken(req: Request, res: Response, next: NextFunction) {
        // RFC 6749 §5.1: the authorization server MUST include these on every token response —
        // success or error — so it's never cached by an intermediary. Set unconditionally,
        // before any validation that could throw, so it's present on every possible response
        // this handler produces (Ticket SEC-012, Finding OAUTH-08).
        res.set({
            "Cache-Control": "no-store",
            Pragma: "no-cache",
        });

        try {
            const params = tokenValidator.validate(req.body as Record<string, unknown>);

            // Authorization code grant
            if (params.grant_type === "authorization_code") {
                // Validate client — params.client_id is the wire protocol's public
                // OAuth client_id, resolved here to our internal OAuthClient row. Enforces the
                // client's registered tokenEndpointAuthMethod (Finding OAUTH-05, Ticket SEC-008).
                const client = await authenticateClient(params.client_id, params.client_secret, {
                    ip: req.ip,
                    userAgent: req.get("User-Agent"),
                });

                // Consume and verify
                const {
                    userId,
                    scope,
                    nonce,
                    correlationId,
                    ip: browserIp,
                    userAgent: browserUserAgent,
                } = await authorizationCodeService.consumeCode({
                    rawCode: params.code,
                    clientId: client.id,
                    redirectUri: params.redirect_uri,
                    codeVerifier: params.code_verifier,
                    pkceRequired: pkceIsRequired(client),
                    ip: req.ip,
                    userAgent: req.get("User-Agent"),
                });

                // Fetch user for token claims
                const user = await prisma.user.findUnique({ where: { id: userId } });

                if (!user) {
                    throw new AppError(404, "user_not_found", "User not found");
                }

                // Issue full token set, ID token included
                const tokens = await tokenService.IssueTokenSet({
                    userId: user.id,
                    oauthClientId: client.id,
                    publicClientId: client.clientId,
                    scope,
                    role: user.role,
                    email: user.email,
                    name: user.givenName && user.familyName ? `${user.givenName} ${user.familyName}` : undefined,
                    givenName: user.givenName ?? undefined,
                    familyName: user.familyName ?? undefined,
                    picture: user.picture ?? undefined,
                    emailVerified: user.emailVerified,
                    nonce: nonce ?? undefined,
                    // The token exchange itself (this request) is normally made server-to-server
                    // by the third-party app's own backend, not the end user's browser — so its
                    // req.ip/User-Agent would just describe that backend, not the real device.
                    // The auth code carried the browser's own IP/UA from the /oauth/callback or
                    // /oauth/consent step, where the browser really was the one calling us.
                    ip: browserIp ?? undefined,
                    userAgent: browserUserAgent ?? undefined,
                    accessTokenLifetimeSeconds: client.accessTokenLifetimeSeconds,
                    refreshTokenLifetimeSeconds: client.refreshTokenLifetimeSeconds,
                    offlineAccessRequired: client.offlineAccessRequired,
                });

                auditService.logTokenIssued(
                    user.id,
                    client.id,
                    req.ip,
                    req.get("User-Agent"),
                    correlationId ?? undefined
                );
                webhookService.deliverEventForClient("token.issued", client.id, {
                    clientId: client.id,
                    userId: user.id,
                    scope,
                });

                res.json(
                    suppressRefreshTokenForPublicClients(
                        {
                            access_token: tokens.accessToken,
                            id_token: tokens.idToken,
                            refresh_token: tokens.refreshToken,
                            token_type: tokens.tokenType,
                            expires_in: tokens.expiresIn,
                            scope: tokens.scope,
                        },
                        client
                    )
                );

                return;
            }

            // Refresh token grant
            if (params.grant_type === "refresh_token") {
                // Validate client identity — params.client_id is the wire protocol's public
                // OAuth client_id, resolved here to our internal OAuthClient row. Enforces the
                // client's registered tokenEndpointAuthMethod (Finding OAUTH-05, Ticket SEC-008).
                const client = await authenticateClient(params.client_id, params.client_secret, {
                    ip: req.ip,
                    userAgent: req.get("User-Agent"),
                });

                const tokens = await tokenService.rotateRefreshToken(params.refresh_token, client.id);

                webhookService.deliverEventForClient("token.refreshed", client.id, { clientId: client.id });

                res.json(
                    suppressRefreshTokenForPublicClients(
                        {
                            access_token: tokens.accessToken,
                            id_token: tokens.idToken,
                            refresh_token: tokens.refreshToken,
                            token_type: tokens.tokenType,
                            expires_in: tokens.expiresIn,
                            scope: tokens.scope,
                        },
                        client
                    )
                );
            }
        } catch (err) {
            next(err);
        }
    },
};
