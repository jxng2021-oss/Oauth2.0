// Concurrency: refresh-token rotation under parallel requests, against real Postgres + Redis.
// Contract (token.service.ts rotateRefreshToken, Finding OAUTH-04 / SEC-041):
//   - N simultaneous rotations of one token mint exactly ONE successor (no family fork);
//   - every concurrent caller receives that same successor (Redis lock + grace cache);
//   - presenting the old token after the grace window is reuse: the whole family is revoked.
import crypto from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { tokenService } from "../token/token.service.js";
import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";
import { createClientFixture, disconnect, sha256Hex } from "./fixtures.js";

const PARALLEL = 10;

describe("refresh token rotation (real Postgres + Redis)", () => {
    let fixture: Awaited<ReturnType<typeof createClientFixture>>;

    beforeEach(async () => {
        fixture = await createClientFixture();
    });

    afterEach(async () => {
        await fixture.cleanup();
    });

    afterAll(async () => {
        await disconnect();
    });

    async function seedRefreshToken(target = fixture) {
        const raw = crypto.randomBytes(64).toString("hex");
        const family = crypto.randomUUID();
        const hour = 60 * 60 * 1000;
        await prisma.refreshToken.create({
            data: {
                tokenHash: sha256Hex(raw),
                oauthClientId: target.client.id,
                userId: target.user.id,
                family,
                expiresAt: new Date(Date.now() + hour),
                absoluteExpiresAt: new Date(Date.now() + 24 * hour),
            },
        });
        return { raw, family };
    }

    it(`${PARALLEL} parallel rotations mint exactly one successor, shared by every caller`, async () => {
        const { raw, family } = await seedRefreshToken();

        const results = await Promise.allSettled(
            Array.from({ length: PARALLEL }, () => tokenService.rotateRefreshToken(raw))
        );

        const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
        expect(rejected.map((r) => String(r.reason?.message ?? r.reason))).toEqual([]);
        const successors = new Set(
            results.map((r) => (r as PromiseFulfilledResult<{ refreshToken?: string }>).value.refreshToken)
        );
        expect(successors.size).toBe(1);
        const [successor] = [...successors];
        expect(successor).toBeTruthy();

        const familyRows = await prisma.refreshToken.findMany({ where: { family } });
        expect(familyRows).toHaveLength(2); // the original + one successor, never a fork
        const original = familyRows.find((t) => t.tokenHash === sha256Hex(raw));
        const next = familyRows.find((t) => t.tokenHash === sha256Hex(successor!));
        expect(original?.revokedAt).not.toBeNull();
        expect(next?.revokedAt).toBeNull();
    });

    it("reusing a rotated token after the grace window revokes the whole family", async () => {
        const { raw, family } = await seedRefreshToken();
        const first = await tokenService.rotateRefreshToken(raw);

        // Simulate the 10-second grace window elapsing instead of sleeping through it.
        await redis.del(`refresh_grace:${sha256Hex(raw)}`);

        await expect(tokenService.rotateRefreshToken(raw)).rejects.toMatchObject({
            statusCode: 401,
            code: "invalid_grant",
        });

        const live = await prisma.refreshToken.count({ where: { family, revokedAt: null } });
        expect(live).toBe(0);
        // The successor issued by the first rotation is dead too: it can no longer be used.
        await expect(tokenService.rotateRefreshToken(first.refreshToken!)).rejects.toMatchObject({
            code: "invalid_grant",
        });
    });

    it("cookie path: reuse after the grace window revokes the family and the user's access tokens", async () => {
        // rotateCookieRefreshToken only serves the internal first-party "system" application.
        const system = await createClientFixture({ applicationName: "system" });
        try {
            const { raw, family } = await seedRefreshToken(system);
            const first = await tokenService.rotateCookieRefreshToken(raw);
            expect(first.refreshToken).toBeTruthy();

            await redis.del(`refresh_grace:${sha256Hex(raw)}`);
            await expect(tokenService.rotateCookieRefreshToken(raw)).rejects.toMatchObject({
                statusCode: 401,
                code: "invalid_grant",
            });

            expect(await prisma.refreshToken.count({ where: { family, revokedAt: null } })).toBe(0);
            expect(await prisma.accessToken.count({ where: { userId: system.user.id, revokedAt: null } })).toBe(0);
        } finally {
            await system.cleanup();
        }
    });
});
