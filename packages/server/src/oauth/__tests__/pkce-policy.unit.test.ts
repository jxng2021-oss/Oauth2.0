import { describe, it, expect, vi, beforeEach } from "vitest";
import crypto from "crypto";

/**
 * Per-client PKCE policy. PKCE is mandatory for every PUBLIC client and, by default, for every
 * CONFIDENTIAL one. An internal admin may exempt a specific confidential client
 * (pkceRequired = false); it then authenticates with its secret and relies on the OIDC nonce
 * (RFC 9700 section 2.1.1). These tests pin down every branch of that policy at both ends:
 * the authorize request (authorize.validator.ts) and code redemption
 * (authorization-code.service.ts), including the downgrade case where a verifier is presented
 * for a code that was issued without a challenge.
 */

vi.mock("../../lib/prisma.js", () => ({
    prisma: { authorizationCode: { findUnique: vi.fn(), updateMany: vi.fn() } },
}));
vi.mock("../../lib/redis.js", () => ({ redis: { get: vi.fn(), setex: vi.fn(), del: vi.fn() } }));
vi.mock("../../audit/audit.service.js", () => ({ auditService: { logAuthCodeReplay: vi.fn() } }));
vi.mock("../../clients/client.repository.js", () => ({ clientRepository: { findByPublicClientId: vi.fn() } }));
vi.mock("../../clients/client.service.js", () => ({ clientService: { validateRedirectUri: vi.fn() } }));

import { authorizeValidator, pkceIsRequired } from "../validators/authorize.validator.js";
import { authorizationCodeService } from "../services/authorization-code.service.js";
import { clientRepository } from "../../clients/client.repository.js";
import { clientService } from "../../clients/client.service.js";
import { prisma } from "../../lib/prisma.js";

const VERIFIER = "verifier-value-that-is-long-enough-for-pkce-1234567890";
const CHALLENGE = crypto.createHash("sha256").update(VERIFIER).digest("base64url");

function client(clientType: "PUBLIC" | "CONFIDENTIAL", pkceRequired: boolean) {
    return {
        id: "row-1",
        clientId: "client-1",
        clientType,
        pkceRequired,
        allowedScopes: "openid profile email",
        enabled: true,
        application: { isActive: true },
    };
}

function query(overrides: Record<string, unknown> = {}) {
    return {
        client_id: "client-1",
        redirect_uri: "https://rp.example/cb",
        response_type: "code",
        state: "s",
        scope: "openid",
        nonce: "n",
        code_challenge: CHALLENGE,
        code_challenge_method: "S256",
        ...overrides,
    };
}

const noPkce = { code_challenge: undefined, code_challenge_method: undefined };

describe("pkceIsRequired", () => {
    it("always requires PKCE for a public client, even if its flag says otherwise", () => {
        expect(pkceIsRequired({ clientType: "PUBLIC", pkceRequired: false })).toBe(true);
        expect(pkceIsRequired({ clientType: "PUBLIC", pkceRequired: true })).toBe(true);
    });

    it("follows the flag for a confidential client", () => {
        expect(pkceIsRequired({ clientType: "CONFIDENTIAL", pkceRequired: true })).toBe(true);
        expect(pkceIsRequired({ clientType: "CONFIDENTIAL", pkceRequired: false })).toBe(false);
    });
});

describe("authorize request", () => {
    beforeEach(() => vi.clearAllMocks());

    it("accepts a PKCE request from a confidential client and returns the challenge", async () => {
        vi.mocked(clientRepository.findByPublicClientId).mockResolvedValue(client("CONFIDENTIAL", true) as never);
        const out = await authorizeValidator.validate(query());
        expect(out.code_challenge).toBe(CHALLENGE);
        expect(out.code_challenge_method).toBe("S256");
    });

    it("rejects a request without PKCE from a public client, even one flagged as exempt", async () => {
        vi.mocked(clientRepository.findByPublicClientId).mockResolvedValue(client("PUBLIC", false) as never);
        await expect(authorizeValidator.validate(query(noPkce))).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_request",
        });
    });

    it("rejects a request without PKCE from a confidential client that requires it (the default)", async () => {
        vi.mocked(clientRepository.findByPublicClientId).mockResolvedValue(client("CONFIDENTIAL", true) as never);
        await expect(authorizeValidator.validate(query(noPkce))).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_request",
        });
    });

    it("accepts a request without PKCE from an exempt confidential client, storing no challenge", async () => {
        vi.mocked(clientRepository.findByPublicClientId).mockResolvedValue(client("CONFIDENTIAL", false) as never);
        const out = await authorizeValidator.validate(query(noPkce));
        expect(out.code_challenge).toBeNull();
    });

    it("checks the redirect URI before deciding on PKCE, so an unregistered URI is still refused", async () => {
        vi.mocked(clientRepository.findByPublicClientId).mockResolvedValue(client("CONFIDENTIAL", false) as never);
        vi.mocked(clientService.validateRedirectUri).mockImplementationOnce(() => {
            throw Object.assign(new Error("bad redirect"), { statusCode: 400, code: "invalid_request" });
        });
        await expect(authorizeValidator.validate(query(noPkce))).rejects.toThrow("bad redirect");
    });

    it("still requires a nonce from an exempt client (its replacement for PKCE)", async () => {
        vi.mocked(clientRepository.findByPublicClientId).mockResolvedValue(client("CONFIDENTIAL", false) as never);
        await expect(authorizeValidator.validate(query({ ...noPkce, nonce: undefined }))).rejects.toMatchObject({
            code: "invalid_request",
        });
    });

    it.each([
        ["plain method", { code_challenge_method: "plain" }],
        ["method without a challenge", { code_challenge: undefined }],
        ["challenge without a method", { code_challenge_method: undefined }],
    ])("rejects a malformed PKCE request (%s), even from an exempt client", async (_label, overrides) => {
        vi.mocked(clientRepository.findByPublicClientId).mockResolvedValue(client("CONFIDENTIAL", false) as never);
        await expect(authorizeValidator.validate(query(overrides))).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_request",
        });
    });
});

describe("authorize request: scopes", () => {
    beforeEach(() => vi.clearAllMocks());

    it("rejects a scope the server supports but this client is not registered for", async () => {
        vi.mocked(clientRepository.findByPublicClientId).mockResolvedValue(client("CONFIDENTIAL", true) as never);
        await expect(authorizeValidator.validate(query({ scope: "openid offline_access" }))).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_scope",
        });
    });

    it("accepts a subset of the client's registered scopes", async () => {
        vi.mocked(clientRepository.findByPublicClientId).mockResolvedValue(client("CONFIDENTIAL", true) as never);
        await expect(authorizeValidator.validate(query({ scope: "openid email" }))).resolves.toMatchObject({
            scope: "openid email",
        });
    });
});

describe("code redemption", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(prisma.authorizationCode.updateMany).mockResolvedValue({ count: 1 } as never);
    });

    function stored(codeChallenge: string | null) {
        vi.mocked(prisma.authorizationCode.findUnique).mockResolvedValue({
            codeHash: "h",
            oauthClientId: "row-1",
            userId: "user-1",
            redirectUri: "https://rp.example/cb",
            scope: "openid",
            codeChallenge,
            codeChallengeMethod: "S256",
            nonce: "n",
            correlationId: null,
            ipAddress: null,
            userAgent: null,
            used: false,
            expiresAt: new Date(Date.now() + 60_000),
        } as never);
    }

    const redeem = (codeVerifier: string | undefined, pkceRequired?: boolean) =>
        authorizationCodeService.consumeCode({
            rawCode: "c",
            clientId: "row-1",
            redirectUri: "https://rp.example/cb",
            codeVerifier,
            pkceRequired,
        });

    it("redeems a PKCE code with the matching verifier", async () => {
        stored(CHALLENGE);
        await expect(redeem(VERIFIER, true)).resolves.toMatchObject({ userId: "user-1" });
    });

    it("refuses a PKCE code redeemed without a verifier, and does not burn the code", async () => {
        stored(CHALLENGE);
        await expect(redeem(undefined, false)).rejects.toMatchObject({ statusCode: 400, code: "invalid_grant" });
        expect(prisma.authorizationCode.updateMany).not.toHaveBeenCalled();
    });

    it("refuses a PKCE code redeemed with the wrong verifier", async () => {
        stored(CHALLENGE);
        await expect(redeem("x".repeat(50), true)).rejects.toMatchObject({ code: "invalid_grant" });
        expect(prisma.authorizationCode.updateMany).not.toHaveBeenCalled();
    });

    it("redeems a code issued without PKCE for a client that is still exempt", async () => {
        stored(null);
        await expect(redeem(undefined, false)).resolves.toMatchObject({ userId: "user-1" });
        expect(prisma.authorizationCode.updateMany).toHaveBeenCalledTimes(1);
    });

    it("refuses a code issued without PKCE once the client requires PKCE again", async () => {
        stored(null);
        await expect(redeem(undefined, true)).rejects.toMatchObject({ code: "invalid_grant" });
    });

    it("treats an omitted pkceRequired as required (fail safe)", async () => {
        stored(null);
        await expect(redeem(undefined)).rejects.toMatchObject({ code: "invalid_grant" });
    });

    it("refuses a verifier presented for a code issued without a challenge (PKCE downgrade)", async () => {
        stored(null);
        await expect(redeem(VERIFIER, false)).rejects.toMatchObject({ code: "invalid_grant" });
        expect(prisma.authorizationCode.updateMany).not.toHaveBeenCalled();
    });
});
