import type { DiscoveryDocument, PKCEPair, ResolvedConfig, TokenSet } from "./types.js";
/**
 * A PKCE pair. Pass `codeVerifier` to derive the challenge from a verifier you already hold
 * (e.g. one you persisted); otherwise a random one is generated.
 */
export declare function generatePkce(codeVerifier?: string): PKCEPair;
export declare function generateState(): string;
export declare function generateNonce(): string;
export declare function buildAuthorizationUrl(params: {
    endpoints: DiscoveryDocument;
    clientId: string;
    redirectUri: string;
    scope: string;
    state: string;
    nonce: string;
    codeChallenge: string;
}): string;
export declare function exchangeAuthorizationCode(params: {
    config: ResolvedConfig;
    endpoints: DiscoveryDocument;
    code: string;
    redirectUri: string;
    codeVerifier: string;
}): Promise<TokenSet>;
export declare function refreshAccessToken(params: {
    config: ResolvedConfig;
    endpoints: DiscoveryDocument;
    refreshToken: string;
}): Promise<TokenSet>;
/**
 * Revokes a single token (RFC 7009). AuthCore's revocation endpoint authenticates the *caller*
 * via a Bearer access token — pass the session's still-live access token as `bearerToken`
 * (it doesn't need to be the same token being revoked) and the refresh token (preferred, since
 * revoking it also kills the token family) or access token as `token`.
 */
export declare function revokeToken(params: {
    config: ResolvedConfig;
    endpoints: DiscoveryDocument;
    token: string;
    tokenTypeHint?: "access_token" | "refresh_token";
    bearerToken: string;
}): Promise<void>;
//# sourceMappingURL=oauth.d.ts.map