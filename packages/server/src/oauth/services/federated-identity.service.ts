import crypto from "crypto";
import { redis } from "../../lib/redis.js";
import { env } from "../../lib/env.js";
import { AppError } from "../../middleware/error.middleware.js";
import {
    clientOAuthProviderService,
    SUPPORTED_OAUTH_PROVIDERS,
    type SupportedOAuthProvider,
} from "../../clients/client-oauth-provider.service.js";
import { clientRepository } from "../../clients/client.repository.js";
import { authorizationCodeService } from "./authorization-code.service.js";
import { googleAuthService } from "../../users/google-auth.service.js";
import { githubAuthService } from "../../users/github-auth.service.js";
import type { User } from "../../generated/prisma/client.js";

// AuthCore acts as a broker between the developer's own Google/GitHub OAuth app and the
// developer's application: the developer's app never talks to Google/GitHub directly, and
// Google/GitHub only ever see the developer's own OAuth app, never AuthCore's dashboard one.
//
// Responsible for: starting a per-client provider login, exchanging the provider's
// authorization code, normalizing the provider's profile shape, and resolving/creating the
// local AuthCore User. Resuming the underlying /oauth/authorize flow (consent + auth code
// issuance) is left to the caller (see federated-auth.controller.ts), which shares that logic
// with the password-login callback via consentFlowService.

const STATE_PREFIX = "federated:state:";
const STATE_TTL_SECONDS = 60 * 10; // matches the OAuth session TTL these are always paired with

interface FederatedState {
    sessionId: string;
    provider: SupportedOAuthProvider;
}

function assertSupportedProvider(provider: string): asserts provider is SupportedOAuthProvider {
    if (!SUPPORTED_OAUTH_PROVIDERS.includes(provider as SupportedOAuthProvider)) {
        throw new AppError(400, "invalid_provider", `Unsupported OAuth provider: ${provider}`);
    }
}

function callbackRedirectUri(provider: string): string {
    return `${env.AUTH_SERVER_URL}/oauth/providers/${provider}/callback`;
}

// oauthSession.clientId is the internal OAuthClient row id — bring-your-own provider
// credentials are stored per Application (project-wide), not per OAuthClient, so this
// resolves up to the owning application before looking credentials up.
async function resolveApplicationId(oauthClientId: string): Promise<string> {
    const client = await clientRepository.findByClientId(oauthClientId);

    if (!client) {
        throw new AppError(400, "invalid_request", "OAuth client not found for this session");
    }

    return client.applicationId;
}

export const federatedIdentityService = {
    /**
     * Given the in-flight /oauth/authorize session, builds the URL to redirect the browser to
     * the developer's own Google/GitHub OAuth app. The session id is never exposed to the
     * provider directly — it's stored server-side under a one-time state token instead.
     */
    async buildStartUrl(provider: string, sessionId: string): Promise<string> {
        assertSupportedProvider(provider);

        // Confirms the session actually exists/hasn't expired before sending the user off to
        // Google/GitHub, so a stale session_id fails fast with a readable error.
        const oauthSession = await authorizationCodeService.getOAuthSession(sessionId);
        const applicationId = await resolveApplicationId(oauthSession.clientId);

        const credentials = await clientOAuthProviderService.getDecryptedCredentials(applicationId, provider);

        if (!credentials) {
            throw new AppError(
                400,
                "oauth_provider_not_configured",
                `This application has not configured sign-in with ${provider}`
            );
        }

        const state = crypto.randomBytes(24).toString("hex");
        const stateData: FederatedState = { sessionId, provider };
        await redis.setex(`${STATE_PREFIX}${state}`, STATE_TTL_SECONDS, JSON.stringify(stateData));

        const redirectUri = callbackRedirectUri(provider);

        if (provider === "google") {
            return googleAuthService.buildAuthUrl({ clientId: credentials.providerClientId, redirectUri, state });
        }

        return githubAuthService.buildAuthUrl({ clientId: credentials.providerClientId, redirectUri, state });
    },

    /**
     * Given the provider's callback (code + state), recovers the original /oauth/authorize
     * session, exchanges the code using the developer's own app credentials, and resolves the
     * signed-in AuthCore User (creating one if this is their first time signing in anywhere on
     * AuthCore via this provider identity).
     */
    async completeCallback(
        provider: string,
        code: string,
        state: string
    ): Promise<{
        user: User;
        sessionId: string;
    }> {
        assertSupportedProvider(provider);

        const stateKey = `${STATE_PREFIX}${state}`;
        const raw = await redis.get(stateKey);

        if (!raw) {
            throw new AppError(400, "invalid_state", "Sign-in session expired or invalid — please try again");
        }

        await redis.del(stateKey);

        const stored = JSON.parse(raw) as FederatedState;

        if (stored.provider !== provider) {
            throw new AppError(400, "invalid_state", "Provider mismatch for this sign-in session");
        }

        const oauthSession = await authorizationCodeService.getOAuthSession(stored.sessionId);
        const applicationId = await resolveApplicationId(oauthSession.clientId);

        const credentials = await clientOAuthProviderService.getDecryptedCredentials(applicationId, provider);

        if (!credentials) {
            throw new AppError(
                400,
                "oauth_provider_not_configured",
                `This application has not configured sign-in with ${provider}`
            );
        }

        const redirectUri = callbackRedirectUri(provider);

        let user: User;

        if (provider === "google") {
            const profile = await googleAuthService.exchangeCodeWithCredentials({
                clientId: credentials.providerClientId,
                clientSecret: credentials.providerClientSecret,
                redirectUri,
                code,
            });
            user = await googleAuthService.findOrCreateUser(profile);
        } else {
            const { profile, email } = await githubAuthService.exchangeCodeWithCredentials({
                clientId: credentials.providerClientId,
                clientSecret: credentials.providerClientSecret,
                redirectUri,
                code,
            });
            user = await githubAuthService.findOrCreateUser(profile, email);
        }

        return { user, sessionId: stored.sessionId };
    },
};
