import { importJWK } from "jose";
import { JWKSDownloadError } from "./errors.js";
import { parseJsonResponse } from "./utils.js";
/**
 * Downloads, caches, and refreshes the AuthCore signing key set, selecting the
 * correct key by `kid` so callers never need to manage public keys themselves.
 */
export class JwksClient {
    jwksUri;
    fetchImpl;
    cacheMaxAgeMs;
    cache = new Map();
    inFlightFetch = null;
    lastFetchAt = 0;
    constructor(jwksUri, fetchImpl, cacheMaxAgeMs) {
        this.jwksUri = jwksUri;
        this.fetchImpl = fetchImpl;
        this.cacheMaxAgeMs = cacheMaxAgeMs;
    }
    async getKey(kid) {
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
    async refresh() {
        if (this.inFlightFetch) {
            return this.inFlightFetch;
        }
        this.inFlightFetch = this.doRefresh().finally(() => {
            this.inFlightFetch = null;
        });
        return this.inFlightFetch;
    }
    async doRefresh() {
        this.lastFetchAt = Date.now();
        let res;
        try {
            res = await this.fetchImpl(this.jwksUri);
        }
        catch (err) {
            throw new JWKSDownloadError(`Failed to reach JWKS endpoint at ${this.jwksUri}: ${err.message}`);
        }
        if (!res.ok) {
            throw new JWKSDownloadError(`JWKS endpoint returned ${res.status} ${res.statusText}`);
        }
        const body = await parseJsonResponse(res);
        const jwks = body?.keys;
        if (!Array.isArray(jwks)) {
            throw new JWKSDownloadError("JWKS response did not contain a `keys` array");
        }
        const fetchedAt = Date.now();
        const next = new Map();
        for (const jwk of jwks) {
            if (!jwk.kid)
                continue;
            const key = await importJWK(jwk, jwk.alg);
            next.set(jwk.kid, { key, fetchedAt });
        }
        this.cache = next;
    }
}
//# sourceMappingURL=jwks.js.map