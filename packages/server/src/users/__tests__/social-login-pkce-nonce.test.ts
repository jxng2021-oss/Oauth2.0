import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Ticket SEC-039 (matrix rows SOC-04/SOC-05,
 * docs/security/SECURITY-CONTROL-MATRIX.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, neither google-auth.service.ts nor github-auth.service.ts sent a nonce
 * (Google) or code_challenge/code_verifier (either provider) on the outbound authorization
 * request — defense-in-depth against authorization-code interception that the existing
 * confidential client-secret-based exchange already substantially (but not entirely) mitigates.
 * This suite confirms: (1) getAuthUrl's redirect URL for both providers now includes a PKCE
 * code_challenge (S256) and, for Google, a nonce; (2) the code_verifier generated at
 * getAuthUrl-time round-trips correctly through consumeState and is included in the token
 * exchange request body once the callback completes; (3) exchangeCodeWithCredentials only
 * includes code_verifier in the token request when one was actually supplied (backward
 * compatible with federated-identity.service.ts's separate BYO-provider flow, which this ticket
 * did not extend PKCE/nonce to — out of its stated affected-files scope).
 */

vi.mock("../../lib/env.js", () => ({
    env: {
        GOOGLE_CLIENT_ID: "google-client-id",
        GOOGLE_CLIENT_SECRET: "google-client-secret",
        GOOGLE_REDIRECT_URI: "https://accounts.example.com/auth/google/callback",
        GITHUB_CLIENT_ID: "github-client-id",
        GITHUB_CLIENT_SECRET: "github-client-secret",
        GITHUB_REDIRECT_URI: "https://accounts.example.com/auth/github/callback",
    },
}));

const store = new Map<string, string>();

vi.mock("../../lib/redis.js", () => ({
    redis: {
        setex: vi.fn((key: string, _ttl: number, value: string) => {
            store.set(key, value);
            return Promise.resolve("OK");
        }),
        get: vi.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
        del: vi.fn((key: string) => {
            store.delete(key);
            return Promise.resolve(1);
        }),
    },
}));

import { googleAuthService } from "../google-auth.service.js";
import { githubAuthService } from "../github-auth.service.js";

const originalFetch = global.fetch;

describe("Outbound social-login PKCE and (Google) nonce (SEC-039)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        store.clear();
    });

    describe("Google", () => {
        it("getAuthUrl includes a code_challenge (S256) and a nonce", async () => {
            const url = new URL(await googleAuthService.getAuthUrl("accounts"));

            expect(url.searchParams.get("code_challenge_method")).toBe("S256");
            expect(url.searchParams.get("code_challenge")).toBeTruthy();
            expect(url.searchParams.get("nonce")).toBeTruthy();
        });

        it("the code_verifier generated at getAuthUrl-time round-trips through consumeState and reaches the token exchange", async () => {
            const url = new URL(await googleAuthService.getAuthUrl("accounts"));
            const state = url.searchParams.get("state")!;
            const codeChallenge = url.searchParams.get("code_challenge")!;

            const consumed = await googleAuthService.consumeState(state);

            // SHA-256(codeVerifier) base64url === the code_challenge actually sent to Google.
            const crypto = await import("crypto");
            const recomputedChallenge = crypto.createHash("sha256").update(consumed.codeVerifier).digest("base64url");
            expect(recomputedChallenge).toBe(codeChallenge);

            let capturedBody: URLSearchParams | undefined;
            global.fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
                if (url.toString().includes("oauth2.googleapis.com/token")) {
                    capturedBody = init!.body as URLSearchParams;
                    return new Response(
                        JSON.stringify({
                            access_token: "tok",
                            id_token: "idt",
                            expires_in: 3600,
                            token_type: "Bearer",
                        }),
                        { status: 200 }
                    );
                }
                return new Response(JSON.stringify({ sub: "1", email: "a@b.com", email_verified: true }), {
                    status: 200,
                });
            }) as any;

            await googleAuthService.exchangeCode("auth-code", consumed.codeVerifier);

            expect(capturedBody!.get("code_verifier")).toBe(consumed.codeVerifier);
            global.fetch = originalFetch;
        });

        it("exchangeCodeWithCredentials omits code_verifier from the token request when none is supplied (federated/BYO-provider flow)", async () => {
            let capturedBody: URLSearchParams | undefined;
            global.fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
                if (url.toString().includes("oauth2.googleapis.com/token")) {
                    capturedBody = init!.body as URLSearchParams;
                    return new Response(
                        JSON.stringify({
                            access_token: "tok",
                            id_token: "idt",
                            expires_in: 3600,
                            token_type: "Bearer",
                        }),
                        { status: 200 }
                    );
                }
                return new Response(JSON.stringify({ sub: "1", email: "a@b.com", email_verified: true }), {
                    status: 200,
                });
            }) as any;

            await googleAuthService.exchangeCodeWithCredentials({
                clientId: "developer-client",
                clientSecret: "developer-secret",
                redirectUri: "https://developer.example.com/callback",
                code: "auth-code",
            });

            expect(capturedBody!.has("code_verifier")).toBe(false);
            global.fetch = originalFetch;
        });
    });

    describe("GitHub", () => {
        it("getAuthUrl includes a code_challenge (S256)", async () => {
            const url = new URL(await githubAuthService.getAuthUrl("accounts"));

            expect(url.searchParams.get("code_challenge_method")).toBe("S256");
            expect(url.searchParams.get("code_challenge")).toBeTruthy();
        });

        it("the code_verifier generated at getAuthUrl-time round-trips through consumeState", async () => {
            const url = new URL(await githubAuthService.getAuthUrl("accounts"));
            const state = url.searchParams.get("state")!;
            const codeChallenge = url.searchParams.get("code_challenge")!;

            const consumed = await githubAuthService.consumeState(state);

            const crypto = await import("crypto");
            const recomputedChallenge = crypto.createHash("sha256").update(consumed.codeVerifier).digest("base64url");
            expect(recomputedChallenge).toBe(codeChallenge);
            expect(consumed.app).toBe("accounts");
        });
    });
});
