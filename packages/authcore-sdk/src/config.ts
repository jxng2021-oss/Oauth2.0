import { ConfigurationError, DiscoveryError } from "./errors.js";
import { stripTrailingSlash, parseJsonResponse } from "./utils.js";
import type { AuthCoreConfig, ResolvedConfig, DiscoveryDocument } from "./types.js";

const DEFAULT_SCOPE = "openid profile email";
const DEFAULT_JWKS_CACHE_MAX_AGE_MS = 60 * 60 * 1000;
const DEFAULT_SESSION_COOKIE_NAME = "authcore_session";
const DEFAULT_SESSION_REFRESH_SKEW_SECONDS = 30;
const DEFAULT_SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const MIN_SESSION_SECRET_LENGTH = 32;

export function resolveConfig(config: AuthCoreConfig = {}): ResolvedConfig {

    const issuer = config.issuer ?? process.env.AUTHCORE_ISSUER;
    const clientId = config.clientId ?? process.env.AUTHCORE_CLIENT_ID;
    const clientSecret = config.clientSecret ?? process.env.AUTHCORE_CLIENT_SECRET;
    const redirectUri = config.redirectUri ?? process.env.AUTHCORE_REDIRECT_URI;

    if (!issuer) {
        throw new ConfigurationError("`issuer` is required (or set AUTHCORE_ISSUER)");
    }

    if (!clientId) {
        throw new ConfigurationError("`clientId` is required (or set AUTHCORE_CLIENT_ID)");
    }

    let parsedIssuer: URL;
    try {
        parsedIssuer = new URL(issuer);
    } catch {
        throw new ConfigurationError(`\`issuer\` must be a valid URL, received: ${issuer}`);
    }

    if (parsedIssuer.protocol !== "http:" && parsedIssuer.protocol !== "https:") {
        throw new ConfigurationError(`\`issuer\` must use http or https, received: ${issuer}`);
    }

    const sessionSecret = config.sessionSecret ?? process.env.AUTHCORE_SESSION_SECRET;

    if (sessionSecret && sessionSecret.length < MIN_SESSION_SECRET_LENGTH) {
        throw new ConfigurationError(`\`sessionSecret\` must be at least ${MIN_SESSION_SECRET_LENGTH} characters`);
    }

    return {
        issuer: stripTrailingSlash(issuer),
        clientId,
        clientSecret,
        redirectUri,
        scope: config.scope ?? process.env.AUTHCORE_SCOPE ?? DEFAULT_SCOPE,
        fetch: config.fetch ?? globalThis.fetch.bind(globalThis),
        jwksCacheMaxAgeMs: config.jwksCacheMaxAgeMs ?? DEFAULT_JWKS_CACHE_MAX_AGE_MS,
        sessionSecret,
        sessionCookieName: config.sessionCookieName ?? DEFAULT_SESSION_COOKIE_NAME,
        sessionRefreshSkewSeconds: config.sessionRefreshSkewSeconds ?? DEFAULT_SESSION_REFRESH_SKEW_SECONDS,
        sessionMaxAgeSeconds: config.sessionMaxAgeSeconds ?? DEFAULT_SESSION_MAX_AGE_SECONDS,
    };
}

export async function discoverEndpoints(
    issuer: string,
    fetchImpl: typeof fetch,
    clientId: string
): Promise<DiscoveryDocument> {

    const discoveryUrl = `${issuer}/.well-known/openid-configuration?client_id=${encodeURIComponent(clientId)}`;

    let res: Response;
    try {
        res = await fetchImpl(discoveryUrl);
    } catch (err) {
        throw new DiscoveryError(
            `Failed to reach discovery endpoint at ${discoveryUrl}: ${(err as Error).message}`
        );
    }

    if (!res.ok) {
        throw new DiscoveryError(
            `Discovery endpoint returned ${res.status} ${res.statusText} for ${discoveryUrl}`
        );
    }

    const doc = (await parseJsonResponse(res)) as Partial<DiscoveryDocument>;

    const required = [
        "issuer",
        "authorization_endpoint",
        "token_endpoint",
        "userinfo_endpoint",
        "jwks_uri",
        "revocation_endpoint",
    ] as const;

    for (const field of required) {
        if (!doc[field]) {
            throw new DiscoveryError(`Discovery document is missing required field: ${field}`);
        }
    }

    return doc as DiscoveryDocument;
}
