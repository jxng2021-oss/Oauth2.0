import { describe, it, expect, beforeAll } from "vitest";
import { generateKeyPair, SignJWT } from "jose";
import type { KeyLike } from "jose";
import { verifyAccessToken } from "../verify.js";
import { InvalidTokenError } from "../errors.js";
import type { JwksClient } from "../jwks.js";

/**
 * Regression coverage for Finding OAUTH-10 / SDK-04, Ticket SEC-010
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, verifyAccessToken() called jwtVerify with only { algorithms: ["RS256"] } — no
 * issuer/audience check, unlike the sibling verifyIdToken() in the same file. This meant a
 * validly-signed access token issued for one client (or one issuer) would verify successfully
 * even when presented to an SDK instance configured for a completely different client — the
 * signature proves the token came from a trusted key, but nothing checked it was actually
 * *intended* for this relying party. This suite signs real RS256 tokens (via jose, no server
 * dependency needed) and drives verifyAccessToken directly against a stub JwksClient.
 */

const ISSUER = "https://auth.example.com";
const CLIENT_A = "client-a";
const CLIENT_B = "client-b";
const KID = "test-kid-1";

let publicKey: KeyLike;
let privateKey: KeyLike;
let jwks: JwksClient;

async function signAccessToken(overrides: { iss?: string; aud?: string } = {}): Promise<string> {
    return new SignJWT({
        sub: "user-1",
        clientId: CLIENT_A,
        scope: "openid profile",
        role: "USER",
    })
        .setProtectedHeader({ alg: "RS256", kid: KID })
        .setIssuedAt()
        .setIssuer(overrides.iss ?? ISSUER)
        .setAudience(overrides.aud ?? CLIENT_A)
        .setExpirationTime("15m")
        .sign(privateKey);
}

beforeAll(async () => {
    const keyPair = await generateKeyPair("RS256");
    publicKey = keyPair.publicKey;
    privateKey = keyPair.privateKey;

    // Minimal stand-in for JwksClient — verifyAccessToken only ever calls .getKey(kid).
    jwks = { getKey: async () => publicKey } as unknown as JwksClient;
});

describe("verifyAccessToken — explicit iss/aud validation (SEC-010 / OAUTH-10 / SDK-04)", () => {
    it("accepts a token whose iss/aud match the configured values", async () => {
        const token = await signAccessToken();

        const claims = await verifyAccessToken(token, jwks, { issuer: ISSUER, audience: CLIENT_A });

        expect(claims.sub).toBe("user-1");
        expect(claims.aud).toBe(CLIENT_A);
    });

    it("rejects a validly-signed token issued for a different client's audience (cross-client token confusion)", async () => {
        // Signed for Client A, presented to an SDK instance configured for Client B.
        const token = await signAccessToken({ aud: CLIENT_A });

        await expect(verifyAccessToken(token, jwks, { issuer: ISSUER, audience: CLIENT_B })).rejects.toBeInstanceOf(
            InvalidTokenError
        );
    });

    it("rejects a validly-signed token from an unexpected issuer", async () => {
        const token = await signAccessToken({ iss: "https://attacker.example.com" });

        await expect(verifyAccessToken(token, jwks, { issuer: ISSUER, audience: CLIENT_A })).rejects.toBeInstanceOf(
            InvalidTokenError
        );
    });
});
