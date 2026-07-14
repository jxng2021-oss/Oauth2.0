import crypto from "node:crypto";

/**
 * Verifies an AuthCore webhook's `X-Webhook-Signature` header (HMAC-SHA256 over the raw
 * request body, hex-encoded — matches `webhooks.service.ts`'s signing on the server). `payload`
 * must be the *raw, unparsed* request body: mount the webhook route with a raw body parser
 * (e.g. Express's `express.raw({ type: "application/json" })`) — verifying against a
 * re-serialized JSON body will not match, since key order/whitespace aren't guaranteed to
 * round-trip identically.
 */
export function verifyWebhookSignature(
    payload: string | Buffer,
    signature: string | undefined | null,
    secret: string
): boolean {

    if (!signature) return false;

    const expected = crypto.createHmac("sha256", secret).update(payload).digest("hex");

    const expectedBuf = Buffer.from(expected, "hex");
    const providedBuf = Buffer.from(signature, "hex");

    // timingSafeEqual throws on length mismatch rather than returning false — guard first.
    if (expectedBuf.length !== providedBuf.length) return false;

    return crypto.timingSafeEqual(expectedBuf, providedBuf);
}
