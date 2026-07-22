import { describe, it, expect } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";

/**
 * Unit coverage for Finding API-01 / Ticket SEC-021 (21b) — the double-submit-cookie CSRF
 * mechanism layered on top of `verifyOrigin`. See
 * docs/security/SECURITY-REMEDIATION-BACKLOG.md's SEC-021 status note for the full record,
 * including why the token is carried via a response header rather than read from the cookie
 * directly (the frontend and API live on separate origins, so `document.cookie` can't see it).
 */

import { verifyCsrfToken } from "../csrf-token.middleware.js";

function buildApp() {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use(verifyCsrfToken);
    app.all("/mutate", (_req, res) => res.status(200).json({ ok: true }));
    return app;
}

describe("verifyCsrfToken (SEC-021 / API-01)", () => {
    it("issues a csrf_token cookie and mirrors it on the x-csrf-token response header on a safe GET", async () => {
        const res = await request(buildApp()).get("/mutate");
        expect(res.status).toBe(200);
        const cookies = res.headers["set-cookie"] as unknown as string[];
        expect(cookies.some((c) => c.startsWith("csrf_token="))).toBe(true);
        expect(res.headers["x-csrf-token"]).toEqual(expect.any(String));
    });

    it("allows a request with an Authorization: Bearer header with no csrf token at all", async () => {
        const res = await request(buildApp())
            .post("/mutate")
            .set("Authorization", "Bearer sometoken")
            .send({});
        expect(res.status).toBe(200);
    });

    it("allows a request with no Origin and no Referer at all (non-browser client)", async () => {
        const res = await request(buildApp()).post("/mutate").send({});
        expect(res.status).toBe(200);
    });

    it("rejects a browser-shaped (Origin-carrying) mutating request with no csrf token", async () => {
        const res = await request(buildApp()).post("/mutate").set("Origin", "https://accounts.example.com").send({});
        expect(res.status).toBe(403);
        expect(res.body.error).toBe("csrf_token_mismatch");
    });

    it("allows a request that echoes back the token learned from a prior response header — the legitimate double-submit flow", async () => {
        const app = buildApp();
        const agent = request.agent(app);

        const bootstrap = await agent.get("/mutate");
        const token = bootstrap.headers["x-csrf-token"];

        const res = await agent
            .post("/mutate")
            .set("Origin", "https://accounts.example.com")
            .set("x-csrf-token", token)
            .send({});

        expect(res.status).toBe(200);
    });

    it("rejects a request presenting a stale/mismatched csrf token", async () => {
        const app = buildApp();
        const agent = request.agent(app);

        await agent.get("/mutate");

        const res = await agent
            .post("/mutate")
            .set("Origin", "https://accounts.example.com")
            .set("x-csrf-token", "attacker-guessed-value")
            .send({});

        expect(res.status).toBe(403);
    });

    it("a cross-site attacker cannot supply the correct token, since it was never exposed to their origin — simulated by omitting the header entirely despite the cookie riding along", async () => {
        const app = buildApp();
        const agent = request.agent(app);
        await agent.get("/mutate");

        // Simulates a forged cross-site request: the browser attaches the victim's cookie
        // automatically, but an attacker page was never CORS-permitted to read the token value.
        const res = await agent.post("/mutate").set("Origin", "https://evil.example.com").send({});
        expect(res.status).toBe(403);
    });
});
