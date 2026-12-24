import crypto from "crypto";
import { prisma } from "../lib/prisma.js";
import { webhookRepository } from "./webhooks.repository.js";
import type { WebhookEvent, WebhookPayload } from "./webhooks.types.js";
import { encryptionService } from "../lib/encryption.service.js";

const MAX_RETRIES = 3;
const RETRY_DELAYS = [1000, 5000, 15000]; // 1s, 5s, 15s

// WebhookSubscription.secret is encrypted at rest (AES-256-GCM via encryptionService), matching
// the pattern already used for User.mfaSecret (Finding CRYPTO-04, Ticket SEC-018 — identical
// shape to Ticket SEC-017's MFA-secret encryption). Storage format matches the same
// `iv:authTag:ciphertext` convention used by mfa.service.ts/client-oauth-provider.service.ts.
//
// unpackWebhookSecret supports BOTH formats during the migration window: a legacy plaintext hex
// secret (crypto.randomBytes(32).toString('hex') — 64 lowercase hex chars, never contains a
// colon) is returned as-is; an encrypted value (always exactly two colons) is decrypted. This
// dual-read path must remain in place until scripts/migrate-webhook-secrets.ts has been run to
// completion in every environment and confirmed to have migrated every row — do not remove the
// plaintext branch before then, or webhook signature generation would produce an invalid
// signature for any not-yet-migrated subscription, silently breaking every receiver's
// verification for that webhook.
export function packWebhookSecret(plainSecret: string): string {
    const { encrypted, iv, authTag } = encryptionService.encrypt(plainSecret);
    return `${iv}:${authTag}:${encrypted}`;
}

export function isEncryptedWebhookSecret(stored: string): boolean {
    return stored.split(":").length === 3;
}

export function unpackWebhookSecret(stored: string): string {
    if (!isEncryptedWebhookSecret(stored)) {
        // Legacy plaintext row, not yet migrated by scripts/migrate-webhook-secrets.ts.
        return stored;
    }
    const [iv, authTag, encrypted] = stored.split(":");
    return encryptionService.decrypt(encrypted, iv, authTag);
}

export const webhookService = {
    // Consent events are Application-scoped now (one consent covers every OAuth client under
    // an app), but webhook subscriptions stay OAuthClient-scoped — deliver to every client
    // under the application so a webhook registered on any of Web/iOS/Android sees the event.
    async deliverEventForApplication(event: WebhookEvent, applicationId: string, data: Record<string, unknown>) {
        const clients = await prisma.oAuthClient.findMany({ where: { applicationId }, select: { id: true } });
        await Promise.all(clients.map((c) => this.deliverEventForClient(event, c.id, data)));
    },

    // Fire-and-forget by design: callers (login, client CRUD, token issuance, etc.)
    // must never block their own response on a third-party endpoint being slow or
    // down, so this is intentionally not meant to be awaited at the call site.
    // Scoped to the one application the event happened on — an application only ever
    // receives its own events, never another application's in the same workspace.
    async deliverEventForClient(event: WebhookEvent, oauthClientId: string, data: Record<string, unknown>) {
        try {
            const subscriptions = await webhookRepository.findByEventForClient(event, oauthClientId);

            const payload: WebhookPayload = {
                id: crypto.randomUUID(),
                event,
                timestamp: new Date().toISOString(),
                data,
            };

            const payloadString = JSON.stringify(payload);

            await Promise.all(
                subscriptions.map((sub) =>
                    this.sendToWebhook(sub.id, sub.url, payloadString, unpackWebhookSecret(sub.secret))
                )
            );
        } catch (err) {
            console.error(`Webhook delivery failed for event ${event}:`, err);
        }
    },

    async sendToWebhook(subscriptionId: string, url: string, payload: string, secret: string): Promise<void> {
        const signature = crypto.createHmac("sha256", secret).update(payload).digest("hex");

        for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
            try {
                const response = await fetch(url, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "X-Webhook-Signature": signature,
                    },
                    body: payload,
                });

                await webhookRepository.recordDelivery(subscriptionId, response.status);

                if (response.ok) {
                    return;
                }

                throw new Error(`HTTP ${response.status}`);
            } catch (err) {
                console.error(`Webhook attempt ${attempt} failed for ${url}:`, err);

                if (attempt < MAX_RETRIES) {
                    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS[attempt - 1]));
                } else {
                    await webhookRepository.recordDelivery(subscriptionId, null);
                }
            }
        }
    },

    async verifySignature(payload: string, signature: string, secret: string): Promise<boolean> {
        const expected = Buffer.from(crypto.createHmac("sha256", secret).update(payload).digest("hex"));
        const presented = Buffer.from(signature);

        // timingSafeEqual throws on a length mismatch; a wrong-length signature is just invalid.
        if (presented.length !== expected.length) {
            return false;
        }

        return crypto.timingSafeEqual(presented, expected);
    },
};
