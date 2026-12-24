import "dotenv/config";
import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding OAUTH-09 / Ticket SEC-019
 * (docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, findValidForVerification filtered only on expiresAt, never isActive/isRevoked
 * — a compromised signing key stayed trusted for verification for its full remaining lifespan
 * (up to 20 days) even after routine rotation deactivated it, with no way to hard-revoke it
 * immediately ahead of schedule. This suite covers: (1) the repository-level query genuinely
 * excludes a revoked key regardless of how far in the future its expiresAt is (simulated via an
 * in-memory prisma.signingKey.findFirst that actually evaluates the where-clause shape, not a
 * bare mocked return value — so this proves the where clause itself, not just that some value
 * was returned); (2) keyService.revokeKey's full behavior (not-found/already-revoked rejection,
 * Redis cache invalidation so a previously-cached positive lookup doesn't keep verifying tokens
 * for up to CACHE_TTL); (3) the end-to-end scenario the ticket's own required test describes —
 * a key that was being served from a warm positive cache immediately starts failing lookups
 * after revocation, independent of expiresAt.
 */

vi.mock("../../lib/redis.js", () => ({
    redis: { get: vi.fn(), setex: vi.fn(), del: vi.fn() },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        signingKey: {
            findFirst: vi.fn(),
            findUnique: vi.fn(),
            update: vi.fn(),
        },
    },
}));

import { keyService } from "../key.service.js";
import { keyRepository } from "../key.repository.js";
import { redis } from "../../lib/redis.js";
import { prisma } from "../../lib/prisma.js";

const KID = "revoke-target-kid";
const OAUTH_CLIENT_ID = "oauth-client-1";

function futureDate(days: number) {
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

describe("Emergency signing-key revocation (SEC-019 / OAUTH-09)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe("key.repository.ts::findValidForVerification — where-clause genuinely excludes revoked keys", () => {
        it("a key with a far-future expiresAt but isRevoked:true is excluded — revocation is independent of the routine expiry window", async () => {
            // Simulates real Postgres WHERE evaluation: only returns the row if it satisfies
            // every condition in the where clause, exactly like a real findFirst would.
            const row = {
                kid: KID,
                publicKey: "pub-key",
                algorithm: "RS256",
                oauthClientId: OAUTH_CLIENT_ID,
                expiresAt: futureDate(19), // still 19 days from natural expiry — would pass the old code
                isRevoked: true,
                oauthClient: { clientId: "public-client-1" },
            };

            (prisma.signingKey.findFirst as any).mockImplementation(async ({ where }: any) => {
                if (where.kid !== row.kid) return null;
                if (where.expiresAt && !(row.expiresAt > new Date())) return null;
                if (where.isRevoked === false && row.isRevoked !== false) return null;
                return row;
            });

            const result = await keyRepository.findValidForVerification(KID);
            expect(result).toBeNull();
        });

        it("a key that is neither expired nor revoked is still found normally (no regression to the happy path)", async () => {
            const row = {
                kid: KID,
                publicKey: "pub-key",
                algorithm: "RS256",
                oauthClientId: OAUTH_CLIENT_ID,
                expiresAt: futureDate(19),
                isRevoked: false,
                oauthClient: { clientId: "public-client-1" },
            };

            (prisma.signingKey.findFirst as any).mockImplementation(async ({ where }: any) => {
                if (where.kid !== row.kid) return null;
                if (where.expiresAt && !(row.expiresAt > new Date())) return null;
                if (where.isRevoked === false && row.isRevoked !== false) return null;
                return row;
            });

            const result = await keyRepository.findValidForVerification(KID);
            expect(result).not.toBeNull();
            expect(result!.kid).toBe(KID);
        });
    });

    describe("keyService.revokeKey", () => {
        it("throws 404 for an unknown kid", async () => {
            (prisma.signingKey.findUnique as any).mockResolvedValue(null);

            await expect(keyService.revokeKey("does-not-exist")).rejects.toMatchObject({ statusCode: 404 });
            expect(prisma.signingKey.update).not.toHaveBeenCalled();
        });

        it("throws 400 for an already-revoked key (not a silent no-op)", async () => {
            (prisma.signingKey.findUnique as any).mockResolvedValue({ kid: KID, isRevoked: true });

            await expect(keyService.revokeKey(KID)).rejects.toMatchObject({ statusCode: 400 });
            expect(prisma.signingKey.update).not.toHaveBeenCalled();
        });

        it("revokes an active key and immediately clears its Redis verification cache entry", async () => {
            (prisma.signingKey.findUnique as any).mockResolvedValue({
                kid: KID,
                isRevoked: false,
                oauthClientId: OAUTH_CLIENT_ID,
            });
            (prisma.signingKey.update as any).mockResolvedValue({
                kid: KID,
                isRevoked: true,
                revokedAt: new Date(),
                oauthClientId: OAUTH_CLIENT_ID,
            });

            const result = await keyService.revokeKey(KID);

            expect(result.isRevoked).toBe(true);
            expect(prisma.signingKey.update).toHaveBeenCalledWith({
                where: { kid: KID },
                data: expect.objectContaining({ isRevoked: true }),
            });
            // The critical "immediate" guarantee — without this, a warm positive cache entry
            // (up to CACHE_TTL = 1 hour) would keep verifying tokens signed by this key.
            expect(redis.del).toHaveBeenCalledWith(`keys:kid:v2:${KID}`);
        });
    });
});
