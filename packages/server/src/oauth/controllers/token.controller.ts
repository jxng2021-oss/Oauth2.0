import type { Request, Response, NextFunction } from "express";
import { tokenValidator } from "../validators/token.validator.js";
import { authorizationCodeService } from "../services/authorization-code.service.js";
import { clientService } from "../../clients/client.service.js";
import { tokenService } from "../../token/index.js";
import { clientRepository } from "../../clients/client.repository.js";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../middleware/error.middleware.js";
import { auditService } from "../../audit/audit.service.js";
import { webhookService } from "../../webhooks/webhooks.service.js";

export const tokenController = {

    async issueToken(req: Request, res: Response, next: NextFunction) {

        try {

            const params = tokenValidator.validate(req.body as Record<string, unknown>);

            // Authorization code grant
            if (params.grant_type === "authorization_code") {

                // Validate client — params.client_id is the wire protocol's public
                // OAuth client_id, resolved here to our internal OAuthClient row.
                const client = params.client_secret ? await clientService.validateCredentials(params.client_id, params.client_secret) : await (async () => {
                    const c = await clientRepository.findByPublicClientId(params.client_id);

                    if (!c || !c.enabled || !c.application.isActive) {
                        throw new AppError(401, "invalid_client", "Client not found or inactive");
                    }

                    if (c.clientType === "CONFIDENTIAL") {
                        throw new AppError(401, "invalid_client", "Confidential clients must provide client_secret");
                    }

                    return c;
                })();

                // Consume and verify
                const { userId, scope, nonce, correlationId, ip: browserIp, userAgent: browserUserAgent } = await authorizationCodeService.consumeCode({
                    rawCode: params.code,
                    clientId: client.id,
                    redirectUri: params.redirect_uri,
                    codeVerifier: params.code_verifier,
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
                });

                auditService.logTokenIssued(user.id, client.id, req.ip, req.get("User-Agent"), correlationId ?? undefined);
                webhookService.deliverEventForClient("token.issued", client.id, { clientId: client.id, userId: user.id, scope });

                res.json({
                    access_token: tokens.accessToken,
                    id_token: tokens.idToken,
                    refresh_token: tokens.refreshToken,
                    token_type: tokens.tokenType,
                    expires_in: tokens.expiresIn,
                    scope: tokens.scope,
                });

                return;
            }

            // Refresh token grant
            if (params.grant_type === "refresh_token") {

                // Validate client identity — params.client_id is the wire protocol's public
                // OAuth client_id, resolved here to our internal OAuthClient row.
                const client = params.client_secret
                    ? await clientService.validateCredentials(params.client_id, params.client_secret)
                    : await (async () => {
                        const c = await clientRepository.findByPublicClientId(params.client_id);

                        if (!c || !c.enabled || !c.application.isActive) {
                            throw new AppError(401, "invalid_client", "Client not found or inactive");
                        }

                        if (c.clientType === "CONFIDENTIAL") {
                            throw new AppError(401, "invalid_client", "Confidential clients must provide client_secret");
                        }

                        return c;
                    })();

                const tokens = await tokenService.rotateRefreshToken(params.refresh_token);

                webhookService.deliverEventForClient("token.refreshed", client.id, { clientId: client.id });

                res.json({
                    access_token: tokens.accessToken,
                    id_token: tokens.idToken,
                    refresh_token: tokens.refreshToken,
                    token_type: tokens.tokenType,
                    expires_in: tokens.expiresIn,
                    scope: tokens.scope,
                });
            }
        } catch (err) {
            next(err);
        }
    }
}
