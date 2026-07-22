import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding PASSKEY-01 / Ticket SEC-033
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, both generateRegistrationOptionsFor and generateLoginOptions requested
 * userVerification: "preferred" — meaningful because passkey login is explicitly treated as a
 * full MFA-equivalent bypass elsewhere in this codebase (security-policy.service.ts's
 * passkeySatisfiesMfa), so a ceremony that only demonstrated user *presence* (a tap, no PIN/
 * biometric) would still grant that MFA-equivalent trust level. This suite covers: (1) both
 * options-generation call sites now request userVerification: "required"; (2) the ticket's own
 * required test — a ceremony that only satisfies user presence, not verification, is rejected.
 * @simplewebauthn/server's verify*Response functions default requireUserVerification to true
 * independent of the advisory "preferred"/"required" hint (confirmed by reading
 * node_modules/@simplewebauthn/server's source directly — neither of our verify calls override
 * this default), so the server-side rejection path already existed; this test exercises it
 * through passkeyService's own error-handling by driving @simplewebauthn/server's verify
 * functions to the same verified:false outcome they produce for a uv:false response, since
 * constructing a real signed WebAuthn assertion is out of scope for a unit test.
 */

const { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } =
    vi.hoisted(() => ({
        generateRegistrationOptions: vi.fn(),
        verifyRegistrationResponse: vi.fn(),
        generateAuthenticationOptions: vi.fn(),
        verifyAuthenticationResponse: vi.fn(),
    }));

vi.mock("@simplewebauthn/server", () => ({
    generateRegistrationOptions,
    verifyRegistrationResponse,
    generateAuthenticationOptions,
    verifyAuthenticationResponse,
}));

vi.mock("../../lib/redis.js", () => ({
    redis: { setex: vi.fn(), get: vi.fn(), del: vi.fn() },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: { user: { findUnique: vi.fn() } },
}));

vi.mock("../passkey.repository.js", () => ({
    passkeyRepository: {
        findByUserId: vi.fn().mockResolvedValue([]),
        findByCredentialId: vi.fn(),
        create: vi.fn(),
        updateCounter: vi.fn(),
    },
}));

import { passkeyService } from "../passkey.service.js";
import { redis } from "../../lib/redis.js";
import { passkeyRepository } from "../passkey.repository.js";

describe("Passkey userVerification is required, not merely preferred (SEC-033 / PASSKEY-01)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe("options generation requests userVerification: required", () => {
        it("generateRegistrationOptionsFor", async () => {
            generateRegistrationOptions.mockResolvedValue({ challenge: "reg-challenge" });

            await passkeyService.generateRegistrationOptionsFor("user-1", "victim@example.com");

            expect(generateRegistrationOptions).toHaveBeenCalledWith(
                expect.objectContaining({
                    authenticatorSelection: expect.objectContaining({ userVerification: "required" }),
                })
            );
        });

        it("generateLoginOptions", async () => {
            generateAuthenticationOptions.mockResolvedValue({ challenge: "auth-challenge" });

            await passkeyService.generateLoginOptions();

            expect(generateAuthenticationOptions).toHaveBeenCalledWith(
                expect.objectContaining({ userVerification: "required" })
            );
        });
    });

    describe("ticket's required test: a ceremony that only satisfies presence, not verification, is rejected", () => {
        it("verifyRegistration rejects when the underlying ceremony did not satisfy user verification", async () => {
            (redis.get as any).mockResolvedValue("expected-challenge");
            // Mirrors exactly what @simplewebauthn/server's verifyRegistrationResponse returns
            // when requireUserVerification (default true) sees flags.uv === false.
            verifyRegistrationResponse.mockResolvedValue({ verified: false });

            await expect(
                passkeyService.verifyRegistration("user-1", {} as any, "My Authenticator")
            ).rejects.toMatchObject({ statusCode: 400, code: "verification_failed" });

            expect(passkeyRepository.create).not.toHaveBeenCalled();
        });

        it("verifyLogin rejects when the underlying ceremony did not satisfy user verification", async () => {
            (redis.get as any).mockResolvedValue("expected-challenge");
            (passkeyRepository.findByCredentialId as any).mockResolvedValue({
                id: "cred-1",
                userId: "user-1",
                credentialId: "cred-1",
                publicKey: Buffer.from("pk").toString("base64url"),
                counter: 0n,
                transports: null,
            });
            verifyAuthenticationResponse.mockResolvedValue({ verified: false });

            await expect(passkeyService.verifyLogin("state-1", {} as any)).rejects.toMatchObject({
                statusCode: 401,
                code: "verification_failed",
            });

            expect(passkeyRepository.updateCounter).not.toHaveBeenCalled();
        });
    });
});
