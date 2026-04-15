import crypto, { sign } from "crypto"
import { webhookRepository } from "./webhooks.repository"
import type { WebhookEvent, WebhookPayload } from "./webhooks.types"

const MAX_RETRIES = 3;
const RETRY_DELAYS = [1000, 5000, 15000]; // 1s, 5s, 15s

export const webhookService = {

    async deliverEvent(event: WebhookEvent, data: Record<string, unknown>) {

        const subscriptons = await webhookRepository.findByEvent(event);

        const payload: WebhookPayload = {
            id: crypto.randomUUID(),
            event,
            timestamp: new Date().toISOString(),
            data,
        };

        const payloadString = JSON.stringify(payload);

        for (const sub of subscriptons) {
            await this.sendToWebhook(sub.url, payloadString, sub.secret);
        }
    },

    async sendToWebhook(url: string, payload: string, secret: string): Promise<void> {

        const signature = crypto.createHmac("sha256", secret).update(payload).digest('hex');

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

                if (response.ok) {
                    console.log(`Webhook delivered to ${url}`);
                    return;
                }

                throw new Error(`HTTP ${response.status}`);
            } catch (err) {
                console.error(`Webhook attempt ${attempt} failed for ${url}:`, err);

                if (attempt < MAX_RETRIES) {
                    await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS[attempt -1]));
                }
            }
        }

        console.error(`Webhook permanently failed for $${url} after ${MAX_RETRIES} attempts`);
    },

    async verifySignature(payload: string, signature: string, secret: string): Promise<boolean> {

        const expected = crypto.createHmac("sha256", secret).update(payload).digest('hex');

        return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
    }
}