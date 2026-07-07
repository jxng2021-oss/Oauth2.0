import type { Request, Response, NextFunction } from "express";
import { tokenValidator } from "../validators/token.validator";
import { authorizationCodeService } from "../services/authorization-code.service";
import { clientService } from "../../clients/client.service";
import { tokenService } from "../../token";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../middleware/error.middleware";
import { auditService } from "../../audit/audit.service";
import { webhookService } from "../../webhooks/webhooks.service";

export const tokenController = {

    async issueToken(req: Request, res: Response, next: NextFunction) {

        try {

            const params = tokenValidator.validate(req.body as Record<string, unknown>);

            // Authorization code grant
            if (params.grant_type === "authorization_code") {

                // Validate client
                const client = params.client_secret ? await clientService.validateCredentials(params.client_id, params.client_secret) : await (async () => {
                    const c = await prisma.client.findUnique({
                        where: { id: params.client_id },
                        include: { redirectUris: true },
                    });

                    if (!c || !c.isActive) {
                        throw new AppError(401, "invalid_client", "Client not found or inactive");
                    }

                    if (c.clientType === "CONFIDENTIAL") {
                        throw new AppError(401, "invalid_client", "Confidential clients must provide client_secret");
                    }

                    return c;
                })();

                // Consume and verify 
                const { userId, scope, nonce, correlationId } = await authorizationCodeService.consumeCode({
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
                    clientId: client.id,
                    clientUuid: client.id,
                    scope,
                    role: user.role,
                    email: user.email,
                    name: user.givenName && user.familyName ? `${user.givenName} ${user.familyName}` : undefined,
                    givenName: user.givenName ?? undefined,
                    familyName: user.familyName ?? undefined,
                    picture: user.picture ?? undefined,
                    emailVerified: user.emailVerified,
                    nonce: nonce ?? undefined,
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

                // Validate client identity
                if (params.client_secret) {
                    await clientService.validateCredentials(params.client_id, params.client_secret);
                } else {
                    const c = await prisma.client.findUnique({ where: { id: params.client_id } });

                    if (!c || !c.isActive) {
                        throw new AppError(401, "invalid_client", "Client not found or inactive");
                    }

                    if (c.clientType === "CONFIDENTIAL") {
                        throw new AppError(401, "invalid_client", "Confidential clients must provide client_secret");
                    }
                }

                const tokens = await tokenService.rotateRefreshToken(params.refresh_token);

                webhookService.deliverEventForClient("token.refreshed", params.client_id, { clientId: params.client_id });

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