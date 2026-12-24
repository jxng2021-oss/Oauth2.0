import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding PASSKEY-02 / Ticket SEC-034
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, verifyRegistration deleted the Redis registration challenge only after a
 * successful verifyRegistrationResponse call, not unconditionally — a thrown/failed verification
 * left the challenge live and retryable until its 5-minute TTL expired, unlike verifyLogin, which
 * already deleted its challenge immediately upon retrieval regardless of outcome. This suite
 * covers the ticket's own required test: trigger a failed registration-verification attempt,
 * then confirm the same challenge cannot be reused for a second attempt.
 */

const { verifyRegistrationResponse } = vi.hoisted(() => ({
    verifyRegistrationResponse: vi.fn(),
}));

vi.mock("@simplewebauthn/server", () => ({
    generateRegistrationOptions: vi.fn(),
    verifyRegistrationResponse,
    generateAuthenticationOptions: vi.fn(),
    verifyAuthenticationResponse: vi.fn(),
}));

// A real in-memory Redis simulation (get/setex/del actually mutate a shared store) rather than
// bare stubbed return values — this is what makes the "cannot be reused for a second attempt"
// assertion genuine: the second call's redis.get must reflect the first call's redis.del.
const store = new Map<string, string>();

vi.mock("../../lib/redis.js", () => ({
    redis: {
        setex: vi.fn((key: string, _ttl: number, value: string) => {
            store.set(key, value);
            return Promise.resolve("OK");
        }),
        get: vi.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
        del: vi.fn((key: string) => {
            const existed = store.delete(key);
            return Promise.resolve(existed ? 1 : 0);
        }),
    },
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

const USER_ID = "user-1";
const CHALLENGE_KEY = `passkey:reg-challenge:${USER_ID}`;

describe("Passkey registration challenge is single-use regardless of verification outcome (SEC-034 / PASSKEY-02)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        store.clear();
        store.set(CHALLENGE_KEY, "the-challenge");
    });

    it("ticket's required test: a failed verification invalidates the challenge — a second attempt with the same challenge is rejected", async () => {
        verifyRegistrationResponse.mockResolvedValue({ verified: false });

        await expect(passkeyService.verifyRegistration(USER_ID, {} as any, "My Authenticator")).rejects.toMatchObject({
            statusCode: 400,
            code: "verification_failed",
        });

        // The challenge must be gone from the store now, before any second attempt is even made.
        expect(store.has(CHALLENGE_KEY)).toBe(false);

        await expect(passkeyService.verifyRegistration(USER_ID, {} as any, "My Authenticator")).rejects.toMatchObject({
            statusCode: 400,
            code: "invalid_state",
        });
    });

    it("a verification call that throws also invalidates the challenge (not just an explicit verified: false)", async () => {
        verifyRegistrationResponse.mockRejectedValue(new Error("malformed attestation object"));

        await expect(passkeyService.verifyRegistration(USER_ID, {} as any, "My Authenticator")).rejects.toThrow(
            "malformed attestation object"
        );

        expect(store.has(CHALLENGE_KEY)).toBe(false);
    });

    it("a successful verification still deletes the challenge exactly once (no regression to the happy path)", async () => {
        const { passkeyRepository } = await import("../passkey.repository.js");
        verifyRegistrationResponse.mockResolvedValue({
            verified: true,
            registrationInfo: {
                credential: { id: "cred-1", publicKey: Buffer.from("pk"), counter: 0 },
                credentialDeviceType: "singleDevice",
                credentialBackedUp: false,
            },
        });

        await passkeyService.verifyRegistration(USER_ID, {} as any, "My Authenticator");

        expect(store.has(CHALLENGE_KEY)).toBe(false);
        expect(passkeyRepository.create).toHaveBeenCalledTimes(1);
    });
});
