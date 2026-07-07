import type { DiscoveryDocument, PKCEPair, ResolvedConfig, TokenSet } from "./types.js";
export declare function generatePkce(): PKCEPair;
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
//# sourceMappingURL=oauth.d.ts.map