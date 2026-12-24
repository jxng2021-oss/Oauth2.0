import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Request, Response } from "express";

/** GET /metrics/prometheus is private (Finding API-04): bearer METRICS_TOKEN, or 404 when unset. */

const envMock = vi.hoisted(() => ({ env: { METRICS_TOKEN: undefined as string | undefined } }));
vi.mock("../../lib/env.js", () => envMock);

import { requireMetricsToken } from "../metrics-auth.middleware.js";

const TOKEN = "t".repeat(40);

function run(authorization?: string) {
    const req = {
        get: (h: string) => (h.toLowerCase() === "authorization" ? authorization : undefined),
    } as unknown as Request;
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(), set: vi.fn().mockReturnThis() };
    const next = vi.fn();
    requireMetricsToken(req, res as unknown as Response, next);
    return { res, next };
}

describe("requireMetricsToken", () => {
    beforeEach(() => {
        envMock.env.METRICS_TOKEN = TOKEN;
    });

    it("lets a scraper with the right bearer token through", () => {
        const { next, res } = run(`Bearer ${TOKEN}`);
        expect(next).toHaveBeenCalledOnce();
        expect(res.status).not.toHaveBeenCalled();
    });

    it.each([
        ["no Authorization header", undefined],
        ["a wrong token", `Bearer ${"x".repeat(40)}`],
        ["a prefix of the token", `Bearer ${TOKEN.slice(0, 20)}`],
        ["an empty bearer", "Bearer "],
        ["another scheme", `Basic ${TOKEN}`],
        ["the token without the scheme", TOKEN],
    ])("answers 401 with a Bearer challenge for %s", (_label, header) => {
        const { next, res } = run(header);
        expect(next).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.set).toHaveBeenCalledWith("WWW-Authenticate", 'Bearer realm="metrics"');
    });

    it("hides the endpoint (404) when no token is configured, even for a request with a token", () => {
        envMock.env.METRICS_TOKEN = undefined;
        const { next, res } = run(`Bearer ${TOKEN}`);
        expect(next).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(404);
    });
});
