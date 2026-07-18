import { prisma } from "../lib/prisma.js";
import { encryptionService } from "../lib/encryption.service.js";
import { env } from "../lib/env.js";
import { AppError } from "../middleware/error.middleware.js";

export const SUPPORTED_OAUTH_PROVIDERS = ["google", "github"] as const;
export type SupportedOAuthProvider = (typeof SUPPORTED_OAUTH_PROVIDERS)[number];

export interface OAuthProviderCallback {
    provider: string;
    providerClientId: string;
    callbackUrl: string;
}

// A single shared callback for every developer's application — the application is already
// encoded in the OAuth session/state by the time this is hit, so one endpoint can look up the
// right session and decrypt the right provider credentials for any application.
function callbackUrlFor(provider: string): string {
    return `${env.AUTH_SERVER_URL}/oauth/providers/${provider}/callback`;
}

function packSecret(providerClientSecret: string): string {
    const { encrypted, iv, authTag } = encryptionService.encrypt(providerClientSecret);
    return `${iv}:${authTag}:${encrypted}`;
}

function unpackSecret(providerClientSecretEnc: string): string {
    const [iv, authTag, encrypted] = providerClientSecretEnc.split(":");
    return encryptionService.decrypt(encrypted, iv, authTag);
}

export const clientOAuthProviderService = {

    // Only checks that no credentials were supplied for a provider that isn't a sign-in
    // method — that direction is always a real mistake (orphaned credentials for a provider
    // the app never offers). A sign-in method with no credentials yet is allowed: providers can
    // be connected later from the application's page, and applicationRepository's
    // missingOAuthProviders flags the app as incomplete in the meantime (see
    // findAllByOwnerSummary / getMissingOAuthProviders).
    validate(
        signInMethods: string,
        oauthProviders: { provider: string; providerClientId: string; providerClientSecret: string }[]
    ): void {
        const methods = signInMethods.split(" ").filter(Boolean);
        const provided = oauthProviders.map((p) => p.provider);

        for (const provider of SUPPORTED_OAUTH_PROVIDERS) {
            const requiresCredentials = methods.includes(provider);
            const hasCredentials = provided.includes(provider);

            if (hasCredentials && !requiresCredentials) {
                throw new AppError(
                    400,
                    "unused_oauth_credentials",
                    `Credentials supplied for "${provider}" but it is not one of the sign-in methods`
                );
            }
        }
    },

    // Which of this application's enabled social sign-in methods still have no matching
    // provider credentials configured — a non-empty result means the application is
    // "incomplete": end users would see e.g. "Continue with Google" but it wouldn't actually
    // work yet.
    getMissingOAuthProviders(signInMethods: string, configuredProviders: string[]): string[] {
        const methods = signInMethods.split(" ").filter(Boolean);
        return SUPPORTED_OAUTH_PROVIDERS.filter(
            (provider) => methods.includes(provider) && !configuredProviders.includes(provider)
        );
    },

    async createForClient(
        applicationId: string,
        oauthProviders: { provider: string; providerClientId: string; providerClientSecret: string }[]
    ): Promise<void> {
        for (const p of oauthProviders) {
            await prisma.applicationOAuthProvider.create({
                data: {
                    applicationId,
                    provider: p.provider,
                    providerClientId: p.providerClientId,
                    providerClientSecretEnc: packSecret(p.providerClientSecret),
                },
            });
        }
    },

    async listForClient(applicationId: string): Promise<OAuthProviderCallback[]> {
        const providers = await prisma.applicationOAuthProvider.findMany({ where: { applicationId } });
        return providers.map((p) => ({
            provider: p.provider,
            providerClientId: p.providerClientId,
            callbackUrl: callbackUrlFor(p.provider),
        }));
    },

    async upsertForClient(
        applicationId: string,
        provider: SupportedOAuthProvider,
        providerClientId: string,
        providerClientSecret: string
    ): Promise<void> {
        const providerClientSecretEnc = packSecret(providerClientSecret);

        await prisma.applicationOAuthProvider.upsert({
            where: { applicationId_provider: { applicationId, provider } },
            create: { applicationId, provider, providerClientId, providerClientSecretEnc },
            update: { providerClientId, providerClientSecretEnc },
        });
    },

    async removeForClient(applicationId: string, provider: SupportedOAuthProvider): Promise<void> {
        await prisma.applicationOAuthProvider.deleteMany({ where: { applicationId, provider } });
    },

    // Used by the federated identity service to fetch the developer's own Google/GitHub app
    // credentials, both to build the initial redirect and to exchange the authorization code.
    async getDecryptedCredentials(
        applicationId: string,
        provider: string
    ): Promise<{ providerClientId: string; providerClientSecret: string } | null> {
        const record = await prisma.applicationOAuthProvider.findUnique({
            where: { applicationId_provider: { applicationId, provider } },
        });

        if (!record) return null;

        return {
            providerClientId: record.providerClientId,
            providerClientSecret: unpackSecret(record.providerClientSecretEnc),
        };
    },
};
