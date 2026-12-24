// Concurrency: an authorization code is single-use even when many redemptions race.
// The unit suite (oauth/__tests__) proves the conditional `updateMany({ where: { used: false } })`
// is issued; only a real Postgres can prove it is actually atomic under parallel requests.
import crypto from "node:crypto";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { authorizationCodeService } from "../oauth/services/authorization-code.service.js";
import { prisma } from "../lib/prisma.js";
import { createClientFixture, disconnect, pkceChallenge, sha256Hex } from "./fixtures.js";

const PARALLEL = 20;
const REDIRECT_URI = "https://app.example.test/callback";

describe("authorization code redemption (real Postgres)", () => {
    let fixture: Awaited<ReturnType<typeof createClientFixture>>;
    const verifier = crypto.randomBytes(32).toString("base64url");

    beforeEach(async () => {
        fixture = await createClientFixture();
    });

    afterEach(async () => {
        await fixture.cleanup();
    });

    afterAll(async () => {
        await disconnect();
    });

    const issueCode = () =>
        authorizationCodeService.generateCode({
            clientId: fixture.client.id,
            userId: fixture.user.id,
            redirectUri: REDIRECT_URI,
            scope: "openid profile",
            codeChallenge: pkceChallenge(verifier),
            codeChallengeMethod: "S256",
            nonce: "n-0S6_WzA2Mj",
        });

    const redeem = (rawCode: string, codeVerifier = verifier) =>
        authorizationCodeService.consumeCode({
            rawCode,
            clientId: fixture.client.id,
            redirectUri: REDIRECT_URI,
            codeVerifier,
        });

    it(`exactly one of ${PARALLEL} parallel redemptions succeeds`, async () => {
        const rawCode = await issueCode();

        const results = await Promise.allSettled(Array.from({ length: PARALLEL }, () => redeem(rawCode)));

        const won = results.filter((r) => r.status === "fulfilled");
        const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
        expect(won).toHaveLength(1);
        expect(lost).toHaveLength(PARALLEL - 1);
        for (const r of lost) {
            expect(r.reason).toMatchObject({ statusCode: 400, code: "invalid_grant" });
        }

        const row = await prisma.authorizationCode.findUnique({ where: { codeHash: sha256Hex(rawCode) } });
        expect(row?.used).toBe(true);
    });

    it("a redeemed code stays dead for later, sequential replays", async () => {
        const rawCode = await issueCode();
        await redeem(rawCode);
        await expect(redeem(rawCode)).rejects.toMatchObject({ code: "invalid_grant" });
    });

    it("a wrong PKCE verifier never consumes the code", async () => {
        const rawCode = await issueCode();
        await expect(redeem(rawCode, "wrong-verifier-wrong-verifier-wrong-verifier")).rejects.toMatchObject({
            code: "invalid_grant",
        });
        // The legitimate client can still redeem it afterwards.
        await expect(redeem(rawCode)).resolves.toMatchObject({ userId: fixture.user.id });
    });
});
