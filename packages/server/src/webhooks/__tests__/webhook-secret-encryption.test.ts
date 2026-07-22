import "dotenv/config";
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import crypto from "crypto";

/**
 * Regression coverage for Finding CRYPTO-04 / Ticket SEC-018
 * (docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, WebhookSubscription.secret was stored as a plain hex string with no
 * encryption at all — a database-read compromise would directly yield usable HMAC-signing
 * secrets for every developer's webhook integration, letting an attacker forge valid
 * X-Webhook-Signature headers against any receiver. This suite covers: (1) the raw
 * pack/unpack round-trip using the real encryptionService (no mocking — packages/server/.env
 * already provides a valid KEY_ENCRYPTION_KEY, loaded automatically the moment env.ts is
 * imported transitively, same mechanism as Ticket SEC-017's mfa-secret-encryption tests);
 * (2) that a delivered webhook's HMAC signature is computed identically whether the stored
 * secret is freshly-encrypted or a legacy plaintext row (migration-correctness — the exact
 * scenario the ticket calls "equally sensitive as the MFA migration in SEC-017", since an
 * incorrectly-decrypted secret produces an invalid signature the receiver silently rejects).
 */

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        oAuthClient: { findMany: vi.fn() },
    },
}));

vi.mock("../webhooks.repository.js", () => ({
    webhookRepository: {
        findByEventForClient: vi.fn(),
        recordDelivery: vi.fn(),
    },
}));

import {
    webhookService,
    packWebhookSecret,
    unpackWebhookSecret,
    isEncryptedWebhookSecret,
} from "../webhooks.service.js";
import { webhookRepository } from "../webhooks.repository.js";

const originalFetch = global.fetch;

describe("Webhook secret encryption at rest (SEC-018 / CRYPTO-04)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe("packWebhookSecret / unpackWebhookSecret / isEncryptedWebhookSecret — pure round-trip", () => {
        it("encrypts a plaintext hex secret into a non-reversible-by-inspection format", () => {
            const plain = crypto.randomBytes(32).toString("hex");
            const packed = packWebhookSecret(plain);

            // The stored value must never itself be the plain, directly-usable-as-an-HMAC-key
            // secret — this is the core regression this ticket closes.
            expect(packed).not.toBe(plain);
            expect(isEncryptedWebhookSecret(packed)).toBe(true);
            expect(isEncryptedWebhookSecret(plain)).toBe(false);
        });

        it("round-trips correctly: unpack(pack(secret)) === secret", () => {
            const plain = crypto.randomBytes(32).toString("hex");
            const packed = packWebhookSecret(plain);
            expect(unpackWebhookSecret(packed)).toBe(plain);
        });

        it("uses a fresh random IV per call — encrypting the same secret twice yields different ciphertext", () => {
            const plain = crypto.randomBytes(32).toString("hex");
            const first = packWebhookSecret(plain);
            const second = packWebhookSecret(plain);
            expect(first).not.toBe(second);
            expect(unpackWebhookSecret(first)).toBe(plain);
            expect(unpackWebhookSecret(second)).toBe(plain);
        });

        it("dual-read fallback: a legacy plaintext value (no colons) passes through unpackWebhookSecret unchanged", () => {
            const legacyPlain = crypto.randomBytes(32).toString("hex");
            expect(unpackWebhookSecret(legacyPlain)).toBe(legacyPlain);
        });

        it("rejects a tampered ciphertext (fails closed, does not silently return garbage as a usable secret)", () => {
            const plain = crypto.randomBytes(32).toString("hex");
            const packed = packWebhookSecret(plain);
            const [iv, authTag, encrypted] = packed.split(":");
            const lastByte = encrypted.slice(-2);
            const flippedByte = lastByte === "00" ? "ff" : "00"; // guaranteed different from the original
            const tampered = `${iv}:${authTag}:${encrypted.slice(0, -2)}${flippedByte}`;
            expect(() => unpackWebhookSecret(tampered)).toThrow();
        });
    });

    describe("webhookService.sendToWebhook — delivery signature correctness through both storage formats", () => {
        beforeEach(() => {
            global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
        });

        it("delivers with a correct HMAC signature when the subscription's secret is freshly-encrypted", async () => {
            const plainSecret = crypto.randomBytes(32).toString("hex");
            const encrypted = packWebhookSecret(plainSecret);

            (webhookRepository.findByEventForClient as any).mockResolvedValue([
                { id: "sub-1", url: "https://example.com/hook", secret: encrypted },
            ]);
            (webhookRepository.recordDelivery as any).mockResolvedValue({});

            await webhookService.deliverEventForClient("user.created", "client-1", { userId: "user-1" });

            expect(global.fetch).toHaveBeenCalledTimes(1);
            const [, init] = (global.fetch as any).mock.calls[0];
            const sentSignature = init.headers["X-Webhook-Signature"];
            const expectedSignature = crypto.createHmac("sha256", plainSecret).update(init.body).digest("hex");

            expect(sentSignature).toBe(expectedSignature);
        });

        it("delivers with a correct HMAC signature when the subscription's secret is still a legacy plaintext row (pre-migration)", async () => {
            const legacyPlainSecret = crypto.randomBytes(32).toString("hex");

            (webhookRepository.findByEventForClient as any).mockResolvedValue([
                { id: "sub-1", url: "https://example.com/hook", secret: legacyPlainSecret },
            ]);
            (webhookRepository.recordDelivery as any).mockResolvedValue({});

            await webhookService.deliverEventForClient("user.created", "client-1", { userId: "user-1" });

            expect(global.fetch).toHaveBeenCalledTimes(1);
            const [, init] = (global.fetch as any).mock.calls[0];
            const sentSignature = init.headers["X-Webhook-Signature"];
            const expectedSignature = crypto.createHmac("sha256", legacyPlainSecret).update(init.body).digest("hex");

            expect(sentSignature).toBe(expectedSignature);
        });
    });

    afterAll(() => {
        global.fetch = originalFetch;
    });
});
