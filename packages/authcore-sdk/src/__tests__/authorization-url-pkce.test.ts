import { describe, it, expect, vi, afterEach } from "vitest";
import crypto from "node:crypto";
import { AuthCore } from "../client.js";
import { generatePkce } from "../oauth.js";
import { ConfigurationError } from "../errors.js";

const ISSUER = "https://auth.example";
const s256 = (v: string) => crypto.createHash("sha256").update(v).digest("base64url");

function sdk() {
    vi.stubGlobal(
        "fetch",
        vi.fn(
            async () =>
                new Response(
                    JSON.stringify({
                        issuer: ISSUER,
                        authorization_endpoint: `${ISSUER}/oauth/authorize`,
                        token_endpoint: `${ISSUER}/oauth/token`,
                        userinfo_endpoint: `${ISSUER}/oauth/userinfo`,
                        revocation_endpoint: `${ISSUER}/oauth/revoke`,
                        jwks_uri: `${ISSUER}/jwks.json`,
                    }),
                    { headers: { "content-type": "application/json" } }
                )
        )
    );
    return new AuthCore({ issuer: ISSUER, clientId: "client-1", redirectUri: "https://rp.example/cb" });
}

afterEach(() => vi.unstubAllGlobals());

describe("getAuthorizationUrl PKCE", () => {
    it("sends the challenge of the verifier it returns", async () => {
        const { url, codeVerifier } = await sdk().getAuthorizationUrl();
        const params = new URL(url).searchParams;
        expect(params.get("code_challenge")).toBe(s256(codeVerifier));
        expect(params.get("code_challenge_method")).toBe("S256");
    });

    it("derives the challenge from a caller-supplied verifier (it used to send a different one)", async () => {
        const mine = "a".repeat(20) + "-._~" + "Z9".repeat(10);
        const { url, codeVerifier } = await sdk().getAuthorizationUrl({ codeVerifier: mine });
        expect(codeVerifier).toBe(mine);
        expect(new URL(url).searchParams.get("code_challenge")).toBe(s256(mine));
    });

    it("rejects a caller-supplied verifier that RFC 7636 does not allow", async () => {
        await expect(sdk().getAuthorizationUrl({ codeVerifier: "too-short" })).rejects.toBeInstanceOf(
            ConfigurationError
        );
        await expect(sdk().getAuthorizationUrl({ codeVerifier: "x".repeat(42) + "!" })).rejects.toBeInstanceOf(
            ConfigurationError
        );
        await expect(sdk().getAuthorizationUrl({ codeVerifier: "x".repeat(129) })).rejects.toBeInstanceOf(
            ConfigurationError
        );
    });
});

describe("generatePkce", () => {
    it("generates a fresh, valid verifier each time", () => {
        const a = generatePkce();
        const b = generatePkce();
        expect(a.codeVerifier).not.toBe(b.codeVerifier);
        expect(a.codeVerifier).toMatch(/^[A-Za-z0-9\-._~]{43,128}$/);
        expect(a.codeChallenge).toBe(s256(a.codeVerifier));
    });
});
