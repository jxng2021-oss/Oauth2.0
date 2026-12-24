import { RateLimiterRedis } from "rate-limiter-flexible";
import { redis } from "../lib/redis.js";
import type { Request, Response, NextFunction } from "express";
import { AppError } from "./error.middleware.js";
import { auditService } from "../audit/audit.service.js";
import { env } from "../lib/env.js";

// Limiters

// Strict, for auth endpoints (login, token exchange)
const authLimiter = new RateLimiterRedis({
    storeClient: redis,
    keyPrefix: "rl:auth",
    points: 10, // 10 requests
    duration: 60, // per 60 seconds
    blockDuration: 60, // block for 60 seconds if exceeded
});

// Moderate, for general API endpoints
const apiLimiter = new RateLimiterRedis({
    storeClient: redis,
    keyPrefix: "rl:api",
    points: 60,
    duration: 60,
});

// Strict, for password reset / MFA endpoints
const sensitiveActionLimiter = new RateLimiterRedis({
    storeClient: redis,
    keyPrefix: "rl:sensitive",
    points: 5,
    duration: 60 * 15, // 5 requests per 15 mins
    blockDuration: 60 * 15,
});

// Baseline for every route, mounted once in index.ts ahead of all routers: a cap on how many
// requests one IP can make across the whole API, on top of the per-route limiters below (which
// stay much stricter where it matters: login, token, password reset, MFA).
const globalLimiter = new RateLimiterRedis({
    storeClient: redis,
    keyPrefix: "rl:global",
    points: env.RATE_LIMIT_GLOBAL_PER_MINUTE,
    duration: 60,
});

export async function globalRateLimit(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
        await globalLimiter.consume(req.ip ?? "unknown");
        next();
    } catch (err) {
        if (err instanceof Error) {
            // The store (Redis) failed, not the limit. Fail open here so a Redis outage doesn't take
            // the whole API down; the per-route limiters on sensitive endpoints still fail closed.
            console.error(`[rate-limit-store-unavailable] global limiter: ${err.message}`);
            next();
            return;
        }
        const retryAfterMs = (err as { msBeforeNext?: number }).msBeforeNext ?? 60_000;
        res.set("Retry-After", String(Math.ceil(retryAfterMs / 1000)));
        auditService.logRateLimitExceeded(req.ip, req.get("User-Agent"), {
            path: req.originalUrl,
            method: req.method,
            userId: req.user?.id,
        });
        next(new AppError(429, "rate_limit_exceeded", "Too many requests, please try again"));
    }
}

// Middleware factories

const createLimiterMiddleware = (limiter: RateLimiterRedis, keyFn: (req: Request) => string) => {
    return async (req: Request, res: Response, next: NextFunction) => {
        try {
            await limiter.consume(keyFn(req));
            next();
        } catch {
            auditService.logRateLimitExceeded(req.ip, req.get("User-Agent"), {
                path: req.originalUrl,
                method: req.method,
                userId: req.user?.id,
            });
            next(new AppError(429, "rate_limit_exceeded", "Too many requests, please try again"));
        }
    };
};

// Rate limit by IP
export const rateLimitByIp = (type: "auth" | "api" | "sensitive") => {
    const limiter = type === "auth" ? authLimiter : type === "sensitive" ? sensitiveActionLimiter : apiLimiter;

    return createLimiterMiddleware(limiter, (req) => req.ip ?? "unknown");
};

// Rate limit by user ID (call after authenticate middleware).
//
// Keyed by user + route + (for the shared /me/security-verification/* endpoints) the specific
// `action` being verified — not by user id alone. A single per-user "sensitive" bucket shared
// across every distinct self-service action meant that unrelated, entirely legitimate flows
// cannibalized each other's budget: registering one passkey alone costs 4 requests (request ->
// confirm -> register/options -> register/verify) against the old shared 5-per-15-min ceiling,
// so removing that same passkey moments later — request -> confirm -> DELETE, 3 more requests
// hitting the *same* bucket — would already be blocked, with zero retries or abuse involved.
// Scoping the budget to the action being performed keeps the actual security property (bound
// repeated guesses/attempts at any one sensitive action) while letting a normal user add then
// remove a passkey, or set up MFA, in the same session without exhausting a shared pool.
export const rateLimitByUser = (type: "auth" | "api" | "sensitive") => {
    const limiter = type === "auth" ? authLimiter : type === "sensitive" ? sensitiveActionLimiter : apiLimiter;

    return createLimiterMiddleware(limiter, (req) => {
        const base = req.user?.id ?? req.ip ?? "unknown";
        const routePath = req.route?.path ?? req.path;
        const action = (req.body as { action?: string } | undefined)?.action;

        return action ? `${base}:${routePath}:${action}` : `${base}:${routePath}`;
    });
};
