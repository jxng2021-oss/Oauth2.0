import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Reproduces the exact webhook-creation CSRF proof-of-concept documented in
 * docs/security/AUDIT-VALIDATION.md and docs/security/INFRASTRUCTURE-OPERATIONS-REVIEW.md's
 * Finding API-01: before the fix, POST /clients/:id/webhooks accepted a bare
 * application/x-www-form-urlencoded body from any cross-site page with zero JavaScript and no
 * CORS preflight, letting an attacker silently register a webhook subscription pointed at an
 * attacker-controlled URL under a victim developer's OAuth client. Ticket SEC-021 closes this
 * two ways simultaneously: (21a) application/x-www-form-urlencoded parsing is no longer mounted
 * globally, so this route can no longer read a form-encoded body at all; (21b) a mismatched
 * Origin/Referer is rejected outright regardless of body content-type.
 */

vi.mock("../../lib/env.js", () => ({
    env: {
        ACCOUNTS_URL: "https://accounts.example.com",
        CONSOLE_URL: "https://console.example.com",
        OAUTH_URL: "https://oauth.example.com",
        ADMIN_URL: "https://admin.example.com",
    },
}));

vi.mock("../../middleware/auth.middleware.js", () => ({
    authenticate: (req: any, res: any, next: any) => {
        const id = req.header("x-test-user-id");
        if (!id) {
            res.status(401).json({ error: "missing_session" });
            return;
        }
        req.user = { id, role: "USER", clientId: "system", scope: "" };
        next();
    },
}));

vi.mock("../../clients/client.repository.js", () => ({
    clientRepository: {
        findByClientId: vi.fn(),
    },
}));

vi.mock("../webhooks.repository.js", () => ({
    webhookRepository: {
        create: vi.fn(),
        findByClient: vi.fn(),
    },
}));

// webhooks.controller.ts now imports packWebhookSecret from webhooks.service.ts (Ticket
// SEC-018), which otherwise pulls in the real encryption.service.ts and its module-level
// KEY_ENCRYPTION_KEY check — irrelevant to this file's actual purpose (CSRF/Origin
// verification), and env.js is already mocked above without that key. Pass-through stub.
vi.mock("../webhooks.service.js", () => ({
    packWebhookSecret: (secret: string) => secret,
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logWebhookCreated: vi.fn(),
    },
}));

import { verifyOrigin } from "../../middleware/csrf-origin.middleware.js";
import { webhookRoutes } from "../webhooks.routes.js";
import { errorMiddleware } from "../../middleware/error.middleware.js";
import { clientRepository } from "../../clients/client.repository.js";
import { webhookRepository } from "../webhooks.repository.js";

const OWNER_ID = "victim-developer";
const CLIENT_ID = "client-1";

function buildApp() {
    const app = express();
    // Mirrors the real production pipeline order in index.ts: JSON body parsing, then Origin
    // verification, then routing. Deliberately NOT mounting express.urlencoded() anywhere,
    // matching the post-SEC-021 production configuration.
    app.use(express.json());
    app.use(verifyOrigin);
    app.use("/clients/:id/webhooks", webhookRoutes);
    app.use(errorMiddleware);
    return app;
}

describe("Webhook creation — CSRF regression (SEC-021 / API-01)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (clientRepository.findByClientId as any).mockResolvedValue({
            id: CLIENT_ID,
            application: { ownerId: OWNER_ID, workspaceId: "ws-1", name: "Victim App" },
        });
        (webhookRepository.create as any).mockResolvedValue({ id: "wh-1" });
    });

    it("the documented PoC: a bare form-urlencoded cross-site POST is rejected (no body parser for it)", async () => {
        const res = await request(buildApp())
            .post(`/clients/${CLIENT_ID}/webhooks`)
            .set("x-test-user-id", OWNER_ID)
            .set("Origin", "https://attacker.example.com") // what a real cross-site <form> submission sends
            .set("Content-Type", "application/x-www-form-urlencoded")
            .send("name=evil&url=https://attacker.example.com/collect&events=user.created");

        // Rejected on two independent grounds: mismatched Origin (403) is checked first in this
        // pipeline; even if Origin verification were somehow bypassed, express.json() alone
        // cannot parse a form-urlencoded body, so `name`/`url`/`events` would never reach the
        // handler as usable fields either.
        expect(res.status).toBe(403);
        expect(webhookRepository.create).not.toHaveBeenCalled();
    });

    it("a same-content-type request from a mismatched Origin is rejected even with a valid session", async () => {
        const res = await request(buildApp())
            .post(`/clients/${CLIENT_ID}/webhooks`)
            .set("x-test-user-id", OWNER_ID)
            .set("Origin", "https://attacker.example.com")
            .send({ name: "evil", url: "https://attacker.example.com/collect", events: ["user.created"] });

        expect(res.status).toBe(403);
        expect(webhookRepository.create).not.toHaveBeenCalled();
    });

    it("legitimate JSON request from the real console origin, with a valid session, succeeds", async () => {
        const res = await request(buildApp())
            .post(`/clients/${CLIENT_ID}/webhooks`)
            .set("x-test-user-id", OWNER_ID)
            .set("Origin", "https://console.example.com")
            .send({ name: "real webhook", url: "https://legit-developer.example.com/hook", events: ["user.created"] });

        expect(res.status).toBe(201);
        expect(webhookRepository.create).toHaveBeenCalledWith(
            expect.objectContaining({ name: "real webhook", ownerId: OWNER_ID, oauthClientId: CLIENT_ID })
        );
    });

    it("legitimate JSON request with a Bearer token (non-cookie, e.g. SDK server-to-server) succeeds regardless of Origin", async () => {
        const res = await request(buildApp())
            .post(`/clients/${CLIENT_ID}/webhooks`)
            .set("x-test-user-id", OWNER_ID)
            .set("Authorization", "Bearer some-valid-token")
            .send({
                name: "server webhook",
                url: "https://legit-developer.example.com/hook",
                events: ["user.created"],
            });

        expect(res.status).toBe(201);
        expect(webhookRepository.create).toHaveBeenCalled();
    });
});
