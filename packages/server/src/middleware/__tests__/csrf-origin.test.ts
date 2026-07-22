import { describe, it, expect, vi } from "vitest";
import express from "express";
import request from "supertest";

/**
 * Unit coverage for Finding API-01 / Ticket SEC-021 (21b) — the server-side Origin/Referer
 * verification middleware. See docs/security/INFRASTRUCTURE-OPERATIONS-REVIEW.md and
 * docs/security/SECURITY-REMEDIATION-BACKLOG.md for the full finding and remediation record.
 */

vi.mock("../../lib/env.js", () => ({
    env: {
        ACCOUNTS_URL: "https://accounts.example.com",
        CONSOLE_URL: "https://console.example.com",
        OAUTH_URL: "https://oauth.example.com",
        ADMIN_URL: "https://admin.example.com",
    },
}));

import { verifyOrigin } from "../csrf-origin.middleware.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use(verifyOrigin);
    app.all("/mutate", (_req, res) => res.status(200).json({ ok: true }));
    return app;
}

describe("verifyOrigin (SEC-021 / API-01)", () => {
    it("allows safe methods (GET) regardless of Origin", async () => {
        const res = await request(buildApp()).get("/mutate").set("Origin", "https://evil.example.com");
        expect(res.status).toBe(200);
    });

    it("allows a request with an Authorization: Bearer header regardless of Origin", async () => {
        const res = await request(buildApp())
            .post("/mutate")
            .set("Origin", "https://evil.example.com")
            .set("Authorization", "Bearer sometoken")
            .send({});
        expect(res.status).toBe(200);
    });

    it("allows a request with no Origin and no Referer at all", async () => {
        const res = await request(buildApp()).post("/mutate").send({});
        expect(res.status).toBe(200);
    });

    it("allows a request whose Origin is one of AuthCore's own first-party frontends", async () => {
        const res = await request(buildApp()).post("/mutate").set("Origin", "https://oauth.example.com").send({});
        expect(res.status).toBe(200);
    });

    it("rejects a request whose Origin is a third-party (attacker-controlled) site — the CSRF case", async () => {
        const res = await request(buildApp()).post("/mutate").set("Origin", "https://evil.example.com").send({});
        expect(res.status).toBe(403);
        expect(res.body.error).toBe("invalid_origin");
    });

    it("rejects a request with no Origin but a mismatched Referer", async () => {
        const res = await request(buildApp())
            .post("/mutate")
            .set("Referer", "https://evil.example.com/attack-page")
            .send({});
        expect(res.status).toBe(403);
    });

    it("allows a request with no Origin but a matching Referer", async () => {
        const res = await request(buildApp())
            .post("/mutate")
            .set("Referer", "https://console.example.com/some/page")
            .send({});
        expect(res.status).toBe(200);
    });

    it("applies to PUT and DELETE as well as POST", async () => {
        const evilPut = await request(buildApp()).put("/mutate").set("Origin", "https://evil.example.com").send({});
        const evilDelete = await request(buildApp()).delete("/mutate").set("Origin", "https://evil.example.com");
        expect(evilPut.status).toBe(403);
        expect(evilDelete.status).toBe(403);
    });
});
