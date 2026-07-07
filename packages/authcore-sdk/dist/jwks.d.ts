import { type KeyLike } from "jose";
/**
 * Downloads, caches, and refreshes the AuthCore signing key set, selecting the
 * correct key by `kid` so callers never need to manage public keys themselves.
 */
export declare class JwksClient {
    private readonly jwksUri;
    private readonly fetchImpl;
    private readonly cacheMaxAgeMs;
    private cache;
    private inFlightFetch;
    private lastFetchAt;
    constructor(jwksUri: string, fetchImpl: typeof fetch, cacheMaxAgeMs: number);
    getKey(kid: string): Promise<KeyLike | Uint8Array>;
    refresh(): Promise<void>;
    private doRefresh;
}
//# sourceMappingURL=jwks.d.ts.map