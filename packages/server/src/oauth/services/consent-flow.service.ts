import { prisma } from "../../lib/prisma";
import { env } from "../../lib/env";
import { auditService } from "../../audit/audit.service";
import { authorizationCodeService, type OAuthSession } from "./authorization-code.service";

export const consentFlowService = {

    /**
     * Given an already-authenticated user and the pending OAuth request, either issues an
     * authorization code directly (if the user already granted this client every requested
     * scope) or returns a redirect to the consent screen. Shared by the password-login
     * callback and the SSO (silent/account-picker) flows so both stay in sync.
     */
    async continueAuthorization(params: {
        sessionId: string;
        oauthSession: OAuthSession;
        userId: string;
        ip?: string;
        userAgent?: string;
    }): Promise<{ redirect: string }> {

        const { sessionId, oauthSession, userId, ip, userAgent } = params;

        const existingConsent = await prisma.userConsent.findUnique({
            where: { userId_clientId: { userId, clientId: oauthSession.clientId } },
        });

        const hasFullConsent = existingConsent?.isActive &&
            oauthSession.scope.split(" ").every((s) => existingConsent.scopes.split(" ").includes(s));

        if (!hasFullConsent) {

            const client = await prisma.client.findUnique({
                where: { id: oauthSession.clientId },
                select: { name: true, appearance: true, logoUri: true },
            });

            const consentUrl = new URL(`${env.OAUTH_URL}/consent`);
            consentUrl.searchParams.set("session_id", sessionId);
            consentUrl.searchParams.set("user_id", userId);
            consentUrl.searchParams.set("client_name", client?.name ?? "Unknown App");
            consentUrl.searchParams.set("scope", oauthSession.scope);
            consentUrl.searchParams.set("appearance", client?.appearance ?? "light");
            if (client?.logoUri) {
                consentUrl.searchParams.set("logo_uri", client.logoUri);
            }

            return { redirect: consentUrl.toString() };
        }

        const rawCode = await authorizationCodeService.generateCode({
            clientId: oauthSession.clientId,
            userId,
            redirectUri: oauthSession.redirectUri,
            scope: oauthSession.scope,
            codeChallenge: oauthSession.codeChallenge,
            codeChallengeMethod: oauthSession.codeChallengeMethod,
            nonce: oauthSession.nonce,
            correlationId: sessionId,
        });

        await auditService.logAuthCodeGenerated(userId, oauthSession.clientId, ip, userAgent, sessionId);

        await authorizationCodeService.deleteOAuthSession(sessionId);

        const redirectUrl = new URL(oauthSession.redirectUri);
        redirectUrl.searchParams.set("code", rawCode);
        redirectUrl.searchParams.set("state", oauthSession.state);

        return { redirect: redirectUrl.toString() };
    },
};
