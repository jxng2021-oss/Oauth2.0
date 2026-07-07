import { importJWK, type JWK, type KeyLike } from "jose";
import { JWKSDownloadError } from "./errors.js";
import { parseJsonResponse } from "./utils.js";

interface CachedKey {
    key: KeyLike | Uint8Array;
    fetchedAt: number;
}

/**
 * Downloads, caches, and refreshes the AuthCore signing key set, selecting the
 * correct key by `kid` so callers never need to manage public keys themselves.
 */
export class JwksClient {

    private readonly jwksUri: string;
    private readonly fetchImpl: typeof fetch;
    private readonly cacheMaxAgeMs: number;
    private cache = new Map<string, CachedKey>();
    private inFlightFetch: Promise<void> | null = null;
    private lastFetchAt = 0;

    constructor(jwksUri: string, fetchImpl: typeof fetch, cacheMaxAgeMs: number) {
        this.jwksUri = jwksUri;
        this.fetchImpl = fetchImpl;
        this.cacheMaxAgeMs = cacheMaxAgeMs;
    }

    async getKey(kid: string): Promise<KeyLike | Uint8Array> {

        const cached = this.cache.get(kid);
        const isFresh = cached && Date.now() - cached.fetchedAt < this.cacheMaxAgeMs;

        if (isFresh) {
            return cached.key;
        }

        // Key missing or stale — refresh from the JWKS endpoint. A minimum interval
        // between real network refreshes stops a flood of unknown-kid requests from
        // hammering the endpoint.
        if (!cached || Date.now() - this.lastFetchAt > 5_000) {
            await this.refresh();
        }

        const refreshed = this.cache.get(kid);

        if (!refreshed) {
            throw new JWKSDownloadError(`No signing key found for kid "${kid}"`);
        }

        return refreshed.key;
    }

    async refresh(): Promise<void> {

        if (this.inFlightFetch) {
            return this.inFlightFetch;
        }

        this.inFlightFetch = this.doRefresh().finally(() => {
            this.inFlightFetch = null;
        });

        return this.inFlightFetch;
    }

    private async doRefresh(): Promise<void> {

        this.lastFetchAt = Date.now();

        let res: Response;
        try {
            res = await this.fetchImpl(this.jwksUri);
        } catch (err) {
            throw new JWKSDownloadError(`Failed to reach JWKS endpoint at ${this.jwksUri}: ${(err as Error).message}`);
        }

        if (!res.ok) {
            throw new JWKSDownloadError(`JWKS endpoint returned ${res.status} ${res.statusText}`);
        }

        const body = await parseJsonResponse(res);
        const jwks = body?.keys as JWK[] | undefined;

        if (!Array.isArray(jwks)) {
            throw new JWKSDownloadError("JWKS response did not contain a `keys` array");
        }

        const fetchedAt = Date.now();
        const next = new Map<string, CachedKey>();

        for (const jwk of jwks) {
            if (!jwk.kid) continue;
            const key = await importJWK(jwk, jwk.alg);
            next.set(jwk.kid, { key, fetchedAt });
        }

        this.cache = next;
    }
}
