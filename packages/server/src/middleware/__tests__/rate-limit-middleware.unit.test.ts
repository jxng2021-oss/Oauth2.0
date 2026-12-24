import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Unit coverage for rate-limit.middleware.ts. rate-limiter-flexible's Redis-backed limiter is
 * replaced by an in-memory stand-in honouring the same `points` / `consume(key)` contract, so
 * these tests prove the limits configured per tier, the keying strategy (IP vs user + route +
 * action), the 429 response and the audit event on rejection — and that a limiter/backing-store
 * failure is treated as a rejection (fail closed).
 */

const limiterState = vi.hoisted(() => ({
    instances: [] as any[],
    failWith: null as Error | null,
}));

vi.mock("rate-limiter-flexible", () => ({
    RateLimiterRedis: class {
        opts: any;
        counts = new Map<string, number>();
        consumed: string[] = [];
        constructor(opts: any) {
            this.opts = opts;
            limiterState.instances.push(this);
        }
        async consume(key: string) {
            this.consumed.push(key);
            if (limiterState.failWith) throw limiterState.failWith;
            const n = (this.counts.get(key) ?? 0) + 1;
            this.counts.set(key, n);
            if (n > this.opts.points) throw { remainingPoints: 0, msBeforeNext: 1000 };
            return { remainingPoints: this.opts.points - n };
        }
    },
}));

vi.mock("../../lib/redis.js", () => ({ redis: { fake: true } }));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: { logRateLimitExceeded: vi.fn() },
}));

import { globalRateLimit, rateLimitByIp, rateLimitByUser } from "../rate-limit.middleware.js";
import { auditService } from "../../audit/audit.service.js";

function limiter(prefix: string) {
    return limiterState.instances.find((l) => l.opts.keyPrefix === prefix);
}

function req(overrides: Record<string, any> = {}) {
    return {
        ip: "1.2.3.4",
        originalUrl: "/users/login",
        method: "POST",
        path: "/login",
        get: (h: string) => (h === "User-Agent" ? "ua" : undefined),
        ...overrides,
    } as any;
}

async function hit(mw: any, r: any) {
    const next = vi.fn();
    await mw(r, {} as any, next);
    return next;
}

describe("rate-limit middleware", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        limiterState.failWith = null;
        for (const l of limiterState.instances) {
            l.counts.clear();
            l.consumed = [];
        }
    });

    it("configures the auth, api and sensitive tiers on the shared Redis client", () => {
        expect(limiter("rl:auth").opts).toMatchObject({
            points: 10,
            duration: 60,
            blockDuration: 60,
            storeClient: { fake: true },
        });
        expect(limiter("rl:api").opts).toMatchObject({ points: 60, duration: 60 });
        expect(limiter("rl:sensitive").opts).toMatchObject({ points: 5, duration: 900, blockDuration: 900 });
    });

    it("rateLimitByIp('auth') allows 10 requests per IP, then returns 429 and audits the 11th", async () => {
        const mw = rateLimitByIp("auth");
        for (let i = 0; i < 10; i++) {
            expect(await hit(mw, req())).toHaveBeenCalledWith();
        }

        const next = await hit(mw, req());

        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 429, code: "rate_limit_exceeded" }));
        expect(auditService.logRateLimitExceeded).toHaveBeenCalledWith("1.2.3.4", "ua", {
            path: "/users/login",
            method: "POST",
            userId: undefined,
        });
        expect(limiter("rl:auth").consumed[0]).toBe("1.2.3.4");
    });

    it("rateLimitByIp buckets are per IP — another address is unaffected", async () => {
        const mw = rateLimitByIp("sensitive");
        for (let i = 0; i < 5; i++) await hit(mw, req());
        expect(await hit(mw, req())).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 429 }));
        expect(await hit(mw, req({ ip: "5.6.7.8" }))).toHaveBeenCalledWith();
    });

    it("rateLimitByIp('api') uses the api tier and keys an unknown IP as 'unknown'", async () => {
        await hit(rateLimitByIp("api"), req({ ip: undefined }));
        expect(limiter("rl:api").consumed).toEqual(["unknown"]);
    });

    it("rateLimitByUser keys by user id + route path", async () => {
        await hit(rateLimitByUser("api"), req({ user: { id: "u1" }, route: { path: "/me" } }));
        expect(limiter("rl:api").consumed).toEqual(["u1:/me"]);
    });

    it("rateLimitByUser scopes the budget by body.action so distinct sensitive actions do not share a bucket", async () => {
        const mw = rateLimitByUser("sensitive");
        const base = { user: { id: "u1" }, route: { path: "/me/security-verification/request" } };
        for (let i = 0; i < 5; i++) await hit(mw, req({ ...base, body: { action: "passkey_register" } }));

        expect(await hit(mw, req({ ...base, body: { action: "passkey_register" } }))).toHaveBeenCalledWith(
            expect.objectContaining({ statusCode: 429 })
        );
        expect(await hit(mw, req({ ...base, body: { action: "mfa_enable" } }))).toHaveBeenCalledWith();
        expect(limiter("rl:sensitive").consumed).toContain("u1:/me/security-verification/request:mfa_enable");
    });

    it("rateLimitByUser falls back to IP and req.path when unauthenticated / unrouted", async () => {
        await hit(rateLimitByUser("auth"), req());
        await hit(rateLimitByUser("auth"), req({ ip: undefined }));
        expect(limiter("rl:auth").consumed).toEqual(["1.2.3.4:/login", "unknown:/login"]);
    });

    it("audits the user id when an authenticated user is throttled", async () => {
        limiterState.failWith = { msBeforeNext: 1 } as any;
        await hit(rateLimitByUser("api"), req({ user: { id: "u9" }, route: { path: "/me" } }));
        expect(auditService.logRateLimitExceeded).toHaveBeenCalledWith(
            "1.2.3.4",
            "ua",
            expect.objectContaining({ userId: "u9" })
        );
    });

    it("fails closed: a limiter/Redis error rejects the request with 429", async () => {
        limiterState.failWith = new Error("redis down");
        const next = await hit(rateLimitByIp("auth"), req());
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 429 }));
    });

    describe("globalRateLimit (every route, per IP)", () => {
        const res = () => ({ set: vi.fn() }) as any;

        it("allows RATE_LIMIT_GLOBAL_PER_MINUTE requests per IP per minute (default 300)", () => {
            expect(limiter("rl:global").opts).toMatchObject({ points: 300, duration: 60, storeClient: { fake: true } });
        });

        it("lets requests through under the limit, keyed by IP", async () => {
            const next = vi.fn();
            await globalRateLimit(req(), res(), next);
            expect(next).toHaveBeenCalledWith();
            expect(limiter("rl:global").consumed).toEqual(["1.2.3.4"]);
        });

        it("answers 429 with Retry-After once one IP is over the limit, audits it, and leaves other IPs alone", async () => {
            for (let i = 0; i < 300; i++) await globalRateLimit(req(), res(), vi.fn());
            const r = res();
            const next = vi.fn();
            await globalRateLimit(req(), r, next);
            expect(next).toHaveBeenCalledWith(
                expect.objectContaining({ statusCode: 429, code: "rate_limit_exceeded" })
            );
            expect(r.set).toHaveBeenCalledWith("Retry-After", "1");
            expect(auditService.logRateLimitExceeded).toHaveBeenCalledWith("1.2.3.4", "ua", {
                path: "/users/login",
                method: "POST",
                userId: undefined,
            });

            const other = vi.fn();
            await globalRateLimit(req({ ip: "5.6.7.8" }), res(), other);
            expect(other).toHaveBeenCalledWith();
        });

        it("fails open when Redis itself fails, so an outage of the store doesn't block the whole API", async () => {
            limiterState.failWith = new Error("redis down");
            vi.spyOn(console, "error").mockImplementation(() => {});
            const next = vi.fn();
            await globalRateLimit(req(), res(), next);
            expect(next).toHaveBeenCalledWith();
            expect(console.error).toHaveBeenCalledWith(expect.stringContaining("[rate-limit-store-unavailable]"));
        });
    });
});
