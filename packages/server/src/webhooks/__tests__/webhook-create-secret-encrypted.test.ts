import "dotenv/config";
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Regression coverage for Finding CRYPTO-04 / Ticket SEC-018
 * (docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Confirms POST /clients/:id/webhooks persists an encrypted secret (never the raw value) while
 * still returning the raw secret once in the response body — the caller needs the usable raw
 * value to configure their receiver, but the database must never hold it in plaintext.
 */

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, _res: any, next: any) => {
        req.user = { id: "owner-1", role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../middleware/client.middleware.js", () => ({
    requireClient: (_req: any, _res: any, next: any) => next(),
}));

vi.mock("../webhooks.repository.js", () => ({
    webhookRepository: {
        create: vi.fn((data: any) => ({ id: "wh-1", ...data, createdAt: new Date() })),
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logWebhookCreated: vi.fn() },
}));

import { webhookRoutes } from "../webhooks.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { webhookRepository } from "../webhooks.repository.js";
import { isEncryptedWebhookSecret, unpackWebhookSecret } from "../webhooks.service.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use("/clients/:id/webhooks", webhookRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("POST /clients/:id/webhooks — secret encrypted at rest (SEC-018 / CRYPTO-04)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("persists an encrypted secret, never the raw value, while still returning the raw secret once in the response", async () => {
        const res = await request(buildApp())
            .post("/clients/client-1/webhooks")
            .send({ name: "My webhook", url: "https://example.com/hook", events: ["user.created"] });

        expect(res.status).toBe(201);

        const [createArgs] = (webhookRepository.create as any).mock.calls[0];
        expect(isEncryptedWebhookSecret(createArgs.secret)).toBe(true);
        expect(createArgs.secret).not.toBe(res.body.secret);

        // The raw secret returned to the caller must actually decrypt back to what was stored.
        expect(unpackWebhookSecret(createArgs.secret)).toBe(res.body.secret);
        expect(res.body.secret).toMatch(/^[0-9a-f]{64}$/);
    });
});
