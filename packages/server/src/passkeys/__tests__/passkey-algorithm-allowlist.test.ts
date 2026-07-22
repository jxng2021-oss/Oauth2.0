import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding PASSKEY-04 / Ticket SEC-036
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, generateRegistrationOptionsFor passed no supportedAlgorithmIDs, relying
 * entirely on @simplewebauthn/server's own inherited default. This is a code-explicitness
 * change only — no behavior change intended — so this test just confirms the declared allowlist
 * is passed through to the library call and matches the library's own current default
 * ([-8, -7, -257]: EdDSA, ES256, RS256) exactly.
 */

const { generateRegistrationOptions } = vi.hoisted(() => ({
    generateRegistrationOptions: vi.fn(),
}));

vi.mock("@simplewebauthn/server", () => ({
    generateRegistrationOptions,
    verifyRegistrationResponse: vi.fn(),
    generateAuthenticationOptions: vi.fn(),
    verifyAuthenticationResponse: vi.fn(),
}));

vi.mock("../../lib/redis.js", () => ({
    redis: { setex: vi.fn(), get: vi.fn(), del: vi.fn() },
}));

vi.mock("../passkey.repository.js", () => ({
    passkeyRepository: { findByUserId: vi.fn().mockResolvedValue([]) },
}));

import { passkeyService } from "../passkey.service.js";

describe("Passkey registration declares an explicit supported-algorithm allowlist (SEC-036 / PASSKEY-04)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        generateRegistrationOptions.mockResolvedValue({ challenge: "reg-challenge" });
    });

    it("passes supportedAlgorithmIDs matching @simplewebauthn/server's own current default (EdDSA, ES256, RS256)", async () => {
        await passkeyService.generateRegistrationOptionsFor("user-1", "victim@example.com");

        expect(generateRegistrationOptions).toHaveBeenCalledWith(
            expect.objectContaining({ supportedAlgorithmIDs: [-8, -7, -257] })
        );
    });
});
