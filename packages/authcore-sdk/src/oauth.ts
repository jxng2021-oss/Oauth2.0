import crypto from "node:crypto";
import { base64UrlEncode, parseJsonResponse } from "./utils.js";
import { ConfigurationError, TokenExchangeError } from "./errors.js";
import type { DiscoveryDocument, PKCEPair, ResolvedConfig, TokenSet } from "./types.js";

// RFC 7636 section 4.1: 43-128 characters from the unreserved set.
const CODE_VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;

/**
 * A PKCE pair. Pass `codeVerifier` to derive the challenge from a verifier you already hold
 * (e.g. one you persisted); otherwise a random one is generated.
 */
export function generatePkce(codeVerifier: string = base64UrlEncode(crypto.randomBytes(32))): PKCEPair {
    if (!CODE_VERIFIER.test(codeVerifier)) {
        throw new ConfigurationError(
            "`codeVerifier` must be 43-128 characters of A-Z, a-z, 0-9, '-', '.', '_' or '~' (RFC 7636)"
        );
    }

    const codeChallenge = base64UrlEncode(crypto.createHash("sha256").update(codeVerifier).digest());

    return { codeVerifier, codeChallenge, codeChallengeMethod: "S256" };
}

export function generateState(): string {
    return base64UrlEncode(crypto.randomBytes(16));
}

export function generateNonce(): string {
    return base64UrlEncode(crypto.randomBytes(16));
}

export function buildAuthorizationUrl(params: {
    endpoints: DiscoveryDocument;
    clientId: string;
    redirectUri: string;
    scope: string;
    state: string;
    nonce: string;
    codeChallenge: string;
}): string {
    const url = new URL(params.endpoints.authorization_endpoint);

    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", params.clientId);
    url.searchParams.set("redirect_uri", params.redirectUri);
    url.searchParams.set("scope", params.scope);
    url.searchParams.set("state", params.state);
    url.searchParams.set("nonce", params.nonce);
    url.searchParams.set("code_challenge", params.codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");

    return url.toString();
}

function toTokenSet(body: Record<string, unknown>): TokenSet {
    if (!body.access_token) {
        throw new TokenExchangeError("Token response is missing access_token", undefined, body);
    }

    return {
        accessToken: body.access_token as string,
        idToken: body.id_token as string | undefined,
        refreshToken: body.refresh_token as string | undefined,
        tokenType: (body.token_type as string) ?? "Bearer",
        expiresIn: Number(body.expires_in ?? 0),
        scope: (body.scope as string) ?? "",
    };
}

async function postForm(
    fetchImpl: typeof fetch,
    tokenEndpoint: string,
    params: Record<string, string | undefined>
): Promise<Record<string, unknown>> {
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined) body.set(key, value);
    }

    const res = await fetchImpl(tokenEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
    });

    const json = await parseJsonResponse(res);

    if (!res.ok) {
        throw new TokenExchangeError(
            (json?.error_description as string) ??
                (json?.error as string) ??
                `Request to ${tokenEndpoint} failed with ${res.status}`,
            res.status,
            json
        );
    }

    return json;
}

export async function exchangeAuthorizationCode(params: {
    config: ResolvedConfig;
    endpoints: DiscoveryDocument;
    code: string;
    redirectUri: string;
    codeVerifier: string;
}): Promise<TokenSet> {
    const redirectUri = params.redirectUri ?? params.config.redirectUri;

    if (!redirectUri) {
        throw new ConfigurationError("`redirectUri` must be provided (or configured on the AuthCore client)");
    }

    const json = await postForm(params.config.fetch, params.endpoints.token_endpoint, {
        grant_type: "authorization_code",
        code: params.code,
        redirect_uri: redirectUri,
        client_id: params.config.clientId,
        client_secret: params.config.clientSecret,
        code_verifier: params.codeVerifier,
    });

    return toTokenSet(json);
}

export async function refreshAccessToken(params: {
    config: ResolvedConfig;
    endpoints: DiscoveryDocument;
    refreshToken: string;
}): Promise<TokenSet> {
    const json = await postForm(params.config.fetch, params.endpoints.token_endpoint, {
        grant_type: "refresh_token",
        refresh_token: params.refreshToken,
        client_id: params.config.clientId,
        client_secret: params.config.clientSecret,
    });

    return toTokenSet(json);
}

/**
 * Revokes a single token (RFC 7009). AuthCore's revocation endpoint authenticates the *caller*
 * via a Bearer access token — pass the session's still-live access token as `bearerToken`
 * (it doesn't need to be the same token being revoked) and the refresh token (preferred, since
 * revoking it also kills the token family) or access token as `token`.
 */
export async function revokeToken(params: {
    config: ResolvedConfig;
    endpoints: DiscoveryDocument;
    token: string;
    tokenTypeHint?: "access_token" | "refresh_token";
    bearerToken: string;
}): Promise<void> {
    const body = new URLSearchParams();
    body.set("token", params.token);
    if (params.tokenTypeHint) body.set("token_type_hint", params.tokenTypeHint);

    const res = await params.config.fetch(params.endpoints.revocation_endpoint, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization: `Bearer ${params.bearerToken}`,
        },
        body: body.toString(),
    });

    if (!res.ok) {
        const json = await parseJsonResponse(res).catch(() => undefined);
        throw new TokenExchangeError(
            (json?.error_description as string) ??
                (json?.error as string) ??
                `Token revocation failed with ${res.status}`,
            res.status,
            json
        );
    }
}
