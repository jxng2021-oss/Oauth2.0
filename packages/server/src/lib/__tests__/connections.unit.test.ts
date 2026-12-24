import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Unit coverage for the connection wiring in lib/: prisma.ts (pg Pool connection string —
 * forced to sslmode=no-verify in production only — PrismaPg adapter, log levels, dev-only
 * global singleton), redis.ts (ioredis options, TLS in production, bounded retry strategy,
 * event logging) and test-connections.ts (connect/ping/disconnect sequence with failures
 * logged, not thrown). The drivers are mocked; nothing connects to a real server.
 */

const captured = vi.hoisted(() => ({
    poolOpts: [] as any[],
    adapterArgs: [] as any[],
    clientOpts: [] as any[],
    redisOpts: [] as any[],
    redisHandlers: {} as Record<string, (...a: any[]) => void>,
}));

vi.mock("pg", () => ({
    Pool: class {
        constructor(opts: any) {
            captured.poolOpts.push(opts);
        }
    },
}));

vi.mock("@prisma/adapter-pg", () => ({
    PrismaPg: class {
        constructor(pool: any) {
            captured.adapterArgs.push(pool);
        }
    },
}));

vi.mock("../../generated/prisma/client.js", () => ({
    PrismaClient: class {
        opts: any;
        constructor(opts: any) {
            this.opts = opts;
            captured.clientOpts.push(opts);
        }
    },
}));

vi.mock("ioredis", () => ({
    Redis: class {
        constructor(opts: any) {
            captured.redisOpts.push(opts);
        }
        on(event: string, fn: (...a: any[]) => void) {
            captured.redisHandlers[event] = fn;
            return this;
        }
    },
}));

const ORIGINAL_ENV = { ...process.env };

function restoreEnv() {
    for (const k of Object.keys(process.env)) {
        if (!(k in ORIGINAL_ENV)) delete process.env[k];
    }
    Object.assign(process.env, ORIGINAL_ENV);
}

function setEnv(vars: Record<string, string | undefined>) {
    for (const [k, v] of Object.entries(vars)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
}

describe("lib/prisma.ts", () => {
    beforeEach(() => {
        vi.resetModules();
        captured.poolOpts.length = 0;
        captured.clientOpts.length = 0;
        captured.adapterArgs.length = 0;
        delete (globalThis as any).prisma;
    });

    afterEach(() => {
        restoreEnv();
        delete (globalThis as any).prisma;
    });

    it("in production rewrites sslmode to no-verify, logs errors only and does not cache on globalThis", async () => {
        setEnv({ NODE_ENV: "production", DATABASE_URL: "postgresql://u:p@db.example:5432/app?sslmode=require" });

        const { prisma } = await import("../prisma.js");

        const url = new URL(captured.poolOpts[0].connectionString);
        expect(url.searchParams.get("sslmode")).toBe("no-verify");
        expect(url.host).toBe("db.example:5432");
        expect(captured.adapterArgs).toHaveLength(1);
        expect((prisma as any).opts.log).toEqual(["error"]);
        expect((globalThis as any).prisma).toBeUndefined();
    });

    it("outside production passes DATABASE_URL through unchanged and caches the client on globalThis", async () => {
        setEnv({ NODE_ENV: "test", DATABASE_URL: "postgresql://u:p@localhost:5432/ci?sslmode=require" });

        const { prisma } = await import("../prisma.js");

        expect(captured.poolOpts[0].connectionString).toBe("postgresql://u:p@localhost:5432/ci?sslmode=require");
        expect((globalThis as any).prisma).toBe(prisma);
    });

    it("in development enables query/warn logging", async () => {
        setEnv({ NODE_ENV: "development", DATABASE_URL: "postgresql://localhost/dev" });
        const { prisma } = await import("../prisma.js");
        expect((prisma as any).opts.log).toEqual(["query", "error", "warn"]);
    });

    it("reuses an existing global client instead of constructing a second one (hot reload)", async () => {
        const existing = { existing: true };
        (globalThis as any).prisma = existing;
        setEnv({ NODE_ENV: "test", DATABASE_URL: "postgresql://localhost/ci" });

        const { prisma } = await import("../prisma.js");

        expect(prisma).toBe(existing);
        expect(captured.clientOpts).toHaveLength(0);
    });

    it("passes an undefined connection string through when DATABASE_URL is unset", async () => {
        setEnv({ NODE_ENV: "production", DATABASE_URL: undefined });
        await import("../prisma.js");
        expect(captured.poolOpts[0].connectionString).toBeUndefined();
    });
});

describe("lib/redis.ts", () => {
    let logSpy: ReturnType<typeof vi.spyOn>;
    let errSpy: ReturnType<typeof vi.spyOn>;

    async function loadRedis(nodeEnv: string, envOverrides: Record<string, unknown> = {}) {
        vi.resetModules();
        process.env.NODE_ENV = nodeEnv;
        vi.doMock("../env.js", () => ({
            env: { REDIS_HOST: "redis.internal", REDIS_PORT: 6380, REDIS_PASSWORD: "", ...envOverrides },
        }));
        await import("../redis.js");
        return captured.redisOpts[captured.redisOpts.length - 1];
    }

    beforeEach(() => {
        captured.redisOpts.length = 0;
        logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
        errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        restoreEnv();
        vi.doUnmock("../env.js");
        logSpy.mockRestore();
        errSpy.mockRestore();
    });

    it("connects with host/port, no password when empty, no TLS outside production and unlimited per-request retries", async () => {
        const opts = await loadRedis("test");
        expect(opts).toMatchObject({
            host: "redis.internal",
            port: 6380,
            password: undefined,
            tls: undefined,
            maxRetriesPerRequest: null,
        });
    });

    it("enables TLS and passes the password in production", async () => {
        const opts = await loadRedis("production", { REDIS_PASSWORD: "s3cret" });
        expect(opts.tls).toEqual({});
        expect(opts.password).toBe("s3cret");
    });

    it("retryStrategy backs off 200ms per attempt, caps at 2s, and gives up after 5 attempts", async () => {
        const { retryStrategy } = await loadRedis("test");
        expect(retryStrategy(1)).toBe(200);
        expect(retryStrategy(3)).toBe(600);
        expect(retryStrategy(5)).toBe(1000);
        expect(retryStrategy(6)).toBeNull();
        expect(errSpy).toHaveBeenCalledWith("Redis: max retries reached, giving up");
    });

    it("logs connect, error and reconnecting events", async () => {
        await loadRedis("test");
        captured.redisHandlers.connect();
        captured.redisHandlers.error(new Error("ECONNRESET"));
        captured.redisHandlers.reconnecting();
        expect(logSpy).toHaveBeenCalledWith("Redis: connected");
        expect(errSpy).toHaveBeenCalledWith("Redis: error", "ECONNRESET");
        expect(logSpy).toHaveBeenCalledWith("Redis: reconnecting...");
    });
});

describe("lib/test-connections.ts", () => {
    const db = {
        $connect: vi.fn(),
        $queryRaw: vi.fn(),
        $disconnect: vi.fn(),
    };
    const rd = { ping: vi.fn(), quit: vi.fn() };
    let logSpy: ReturnType<typeof vi.spyOn>;
    let errSpy: ReturnType<typeof vi.spyOn>;

    async function run() {
        vi.resetModules();
        vi.doMock("../prisma.js", () => ({ prisma: db }));
        vi.doMock("../redis.js", () => ({ redis: rd }));
        await import("../test-connections.js");
        // the module fires testConnections() without awaiting; let it settle
        await vi.waitFor(() => expect(rd.quit).toHaveBeenCalled());
    }

    beforeEach(() => {
        for (const f of [...Object.values(db), ...Object.values(rd)]) f.mockReset();
        logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
        errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.doUnmock("../prisma.js");
        vi.doUnmock("../redis.js");
        logSpy.mockRestore();
        errSpy.mockRestore();
    });

    it("checks Postgres and Redis, logs both results, then closes both connections", async () => {
        const now = new Date("2026-01-01T00:00:00Z");
        db.$queryRaw.mockResolvedValue([{ now }]);
        rd.ping.mockResolvedValue("PONG");

        await run();

        expect(db.$connect).toHaveBeenCalled();
        expect(logSpy).toHaveBeenCalledWith("Postgres connected:", now);
        expect(logSpy).toHaveBeenCalledWith("Redis connected:", "PONG");
        expect(db.$disconnect).toHaveBeenCalled();
        expect(rd.quit).toHaveBeenCalled();
    });

    it("logs each failure and still disconnects", async () => {
        const dbErr = new Error("db down");
        const redisErr = new Error("redis down");
        db.$connect.mockRejectedValue(dbErr);
        rd.ping.mockRejectedValue(redisErr);

        await run();

        expect(errSpy).toHaveBeenCalledWith("Postgres connection failed:", dbErr);
        expect(errSpy).toHaveBeenCalledWith("Redis connection failed", redisErr);
        expect(db.$disconnect).toHaveBeenCalled();
        expect(rd.quit).toHaveBeenCalled();
    });
});
