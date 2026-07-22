import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding OAUTH-13 / ABUSE-01, Ticket SEC-015
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, getKeyByKid only cached positive (found) results — an unknown kid missed the
 * Redis cache on every single call and fell through to a Postgres query every time, so a flood
 * of token-verification attempts bearing random kid values produced a proportional flood of DB
 * queries. This suite simulates a Redis-backed cache with a plain in-memory Map and asserts that
 * repeated lookups for the same unknown kid hit the database only once.
 */

vi.mock("../key.repository.js", () => ({
    keyRepository: {
        findValidForVerification: vi.fn(),
    },
}));

import { keyService } from "../key.service.js";
import { keyRepository } from "../key.repository.js";
import { redis } from "../../lib/redis.js";
import { metricsService } from "../../metrics/metrics.service.js";

const UNKNOWN_KID = "unknown-kid-1";

describe("keyService.getKeyByKid — negative caching for unknown kid (SEC-015 / OAUTH-13 / ABUSE-01)", () => {
    // A minimal in-memory stand-in for the subset of ioredis's API getKeyByKid actually calls
    // (get/setex), so TTL-bearing negative-cache writes behave like the real Redis client would.
    const store = new Map<string, string>();

    beforeEach(() => {
        vi.clearAllMocks();
        metricsService.reset();
        store.clear();
        vi.spyOn(redis, "get").mockImplementation((async (key: string) => store.get(key) ?? null) as any);
        vi.spyOn(redis, "setex").mockImplementation((async (key: string, _ttl: number, value: string) => {
            store.set(key, value);
            return "OK";
        }) as any);
        (keyRepository.findValidForVerification as any).mockResolvedValue(null);
    });

    it("a flood of repeated lookups for the same unknown kid hits the database only once", async () => {
        for (let i = 0; i < 10; i++) {
            await expect(keyService.getKeyByKid(UNKNOWN_KID)).rejects.toMatchObject({ statusCode: 404 });
        }

        expect(keyRepository.findValidForVerification).toHaveBeenCalledTimes(1);
    });

    it("records the negative-cache-hit/miss metric (observability requirement)", async () => {
        for (let i = 0; i < 5; i++) {
            await expect(keyService.getKeyByKid(UNKNOWN_KID)).rejects.toMatchObject({ statusCode: 404 });
        }

        const metrics = metricsService.getMetrics();
        expect(metrics.jwksUnknownKidCacheMisses).toBe(1); // first lookup, DB actually queried
        expect(metrics.jwksUnknownKidCacheHits).toBe(4);   // remaining 4 served from the negative cache
    });

    it("distinct unknown kids each still hit the database once (negative caching is per-kid, not a blanket suppression)", async () => {
        await expect(keyService.getKeyByKid("unknown-a")).rejects.toMatchObject({ statusCode: 404 });
        await expect(keyService.getKeyByKid("unknown-b")).rejects.toMatchObject({ statusCode: 404 });

        expect(keyRepository.findValidForVerification).toHaveBeenCalledTimes(2);
    });

    it("a subsequently-found key for a previously-unknown kid is still returned correctly once the negative cache entry expires (simulated by clearing the store)", async () => {
        await expect(keyService.getKeyByKid(UNKNOWN_KID)).rejects.toMatchObject({ statusCode: 404 });
        expect(keyRepository.findValidForVerification).toHaveBeenCalledTimes(1);

        // Simulate the short negative-cache TTL expiring.
        store.clear();

        (keyRepository.findValidForVerification as any).mockResolvedValue({
            kid: UNKNOWN_KID,
            publicKey: "pub-key-pem",
            algorithm: "RS256",
            publicClientId: "public-client-1",
        });

        const result = await keyService.getKeyByKid(UNKNOWN_KID);
        expect(result.kid).toBe(UNKNOWN_KID);
        expect(keyRepository.findValidForVerification).toHaveBeenCalledTimes(2);
    });
});
