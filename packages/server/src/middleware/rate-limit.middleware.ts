import { RateLimiterRedis } from "rate-limiter-flexible"
import { redis } from "../lib/redis.js"
import type { Request, Response, NextFunction } from "express"
import { AppError } from "./error.middleware.js"
import { auditService } from "../audit/audit.service.js"

// Limiters

// Strict, for auth endpoints (login, token exchange)
const authLimiter = new RateLimiterRedis({
    storeClient: redis,
    keyPrefix: "rl:auth",
    points: 10,             // 10 requests
    duration: 60,           // per 60 seconds
    blockDuration: 60,      // block for 60 seconds if exceeded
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
    duration: 60 * 15,       // 5 requests per 15 mins
    blockDuration: 60 * 15,
});

// Middleware factories

const createLimiterMiddleware = (

    limiter: RateLimiterRedis,
    keyFn: (req: Request) => string
) => {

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
}

// Rate limit by IP
export const rateLimitByIp = (type: "auth" | "api" | "sensitive") => {

    const limiter = type === "auth" ? authLimiter : type === "sensitive" ? sensitiveActionLimiter : apiLimiter;

    return createLimiterMiddleware(limiter, (req) => req.ip ?? "unknown");
};

// Rate limit by user ID (call after authenticate middleware)
export const rateLimitByUser = (type: "auth" | "api" | "sensitive") => {

    const limiter = type === "auth" ? authLimiter : type === "sensitive" ? sensitiveActionLimiter : apiLimiter;

    return createLimiterMiddleware(limiter, (req) => req.user?.id ?? req.ip ?? "unknown")
}