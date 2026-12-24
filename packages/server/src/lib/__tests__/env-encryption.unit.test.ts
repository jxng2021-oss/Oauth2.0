import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Unit coverage for startup validation and at-rest encryption in lib/:
 *  - env.ts refuses to boot (process.exit(1)) on missing/invalid required settings and on
 *    EMAIL_MODE=console in production, and applies the documented defaults otherwise;
 *  - encryption.service.ts refuses to boot without a 32-byte hex KEY_ENCRYPTION_KEY, and its
 *    AES-256-GCM round-trip detects tampering with the ciphertext, the auth tag or the IV.
 *  - email.ts normalises addresses for case-insensitive matching.
 */

// dotenv would otherwise re-populate variables from packages/server/.env on each fresh import.
vi.mock("dotenv/config", () => ({}));

const ORIGINAL_ENV = { ...process.env };

function restoreEnv() {
    for (const k of Object.keys(process.env)) {
        if (!(k in ORIGINAL_ENV)) delete process.env[k];
    }
    Object.assign(process.env, ORIGINAL_ENV);
}

const VALID = {
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://ci:ci@localhost:5432/ci",
    SESSION_SECRET: "x".repeat(32),
};

class ExitCalled extends Error {
    constructor(public code: number | undefined) {
        super(`process.exit(${code})`);
    }
}

describe("lib/env.ts", () => {
    let exitSpy: ReturnType<typeof vi.spyOn>;
    let errSpy: ReturnType<typeof vi.spyOn>;

    async function loadEnvWith(vars: Record<string, string | undefined>) {
        vi.resetModules();
        for (const k of Object.keys(process.env)) delete process.env[k];
        for (const [k, v] of Object.entries(vars)) if (v !== undefined) process.env[k] = v;
        return (await import("../env.js")).env;
    }

    beforeEach(() => {
        exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
            throw new ExitCalled(code);
        }) as any);
        errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        restoreEnv();
        exitSpy.mockRestore();
        errSpy.mockRestore();
    });

    it("applies the documented defaults when only required variables are set", async () => {
        const env = await loadEnvWith(VALID);
        expect(env).toMatchObject({
            NODE_ENV: "test",
            PORT: 4000,
            REDIS_HOST: "localhost",
            REDIS_PORT: 6379,
            ACCOUNTS_URL: "http://localhost:3000",
            CONSOLE_URL: "http://localhost:3001",
            OAUTH_URL: "http://localhost:3002",
            ADMIN_URL: "http://localhost:3003",
            SMTP_TLS_REJECT_UNAUTHORIZED: "true",
            EMAIL_MODE: "smtp",
        });
    });

    it("coerces numeric ports from strings", async () => {
        const env = await loadEnvWith({ ...VALID, PORT: "8080", REDIS_PORT: "6380", SMTP_PORT: "465" });
        expect([env.PORT, env.REDIS_PORT, env.SMTP_PORT]).toEqual([8080, 6380, 465]);
    });

    it("exits with code 1 when DATABASE_URL is missing", async () => {
        await expect(loadEnvWith({ ...VALID, DATABASE_URL: undefined })).rejects.toMatchObject({ code: 1 });
        expect(errSpy).toHaveBeenCalledWith("Invalid environment variables:");
    });

    it("exits when SESSION_SECRET is shorter than 32 characters", async () => {
        await expect(loadEnvWith({ ...VALID, SESSION_SECRET: "short" })).rejects.toMatchObject({ code: 1 });
    });

    it("exits on a non-URL app URL", async () => {
        await expect(loadEnvWith({ ...VALID, CONSOLE_URL: "not a url" })).rejects.toMatchObject({ code: 1 });
    });

    it("refuses EMAIL_MODE=console in production (it would log verification codes)", async () => {
        await expect(loadEnvWith({ ...VALID, NODE_ENV: "production", EMAIL_MODE: "console" })).rejects.toMatchObject({
            code: 1,
        });
        const flattened = errSpy.mock.calls.find((c: unknown[]) => typeof c[0] === "object")?.[0] as any;
        expect(flattened.EMAIL_MODE[0]).toContain("not allowed in production");
    });

    it("allows EMAIL_MODE=console outside production", async () => {
        const env = await loadEnvWith({ ...VALID, NODE_ENV: "development", EMAIL_MODE: "console" });
        expect(env.EMAIL_MODE).toBe("console");
    });
});

describe("lib/encryption.service.ts", () => {
    const KEY = "ab".repeat(32);
    let exitSpy: ReturnType<typeof vi.spyOn>;
    let errSpy: ReturnType<typeof vi.spyOn>;

    async function loadWithKey(key: string | undefined) {
        vi.resetModules();
        if (key === undefined) delete process.env.KEY_ENCRYPTION_KEY;
        else process.env.KEY_ENCRYPTION_KEY = key;
        return (await import("../encryption.service.js")).encryptionService;
    }

    beforeEach(() => {
        exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
            throw new ExitCalled(code);
        }) as any);
        errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        restoreEnv();
        exitSpy.mockRestore();
        errSpy.mockRestore();
    });

    it.each([
        ["missing", undefined],
        ["too short", "ab".repeat(16)],
        ["not hex", "zz".repeat(32)],
    ])("refuses to start when KEY_ENCRYPTION_KEY is %s", async (_label, key) => {
        await expect(loadWithKey(key)).rejects.toMatchObject({ code: 1 });
        expect(errSpy).toHaveBeenCalledWith("KEY_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)");
    });

    it("round-trips plaintext with a fresh 16-byte IV and 16-byte tag each time", async () => {
        const svc = await loadWithKey(KEY);
        const a = svc.encrypt("JBSWY3DPEHPK3PXP");
        const b = svc.encrypt("JBSWY3DPEHPK3PXP");

        expect(a.iv).toMatch(/^[0-9a-f]{32}$/);
        expect(a.authTag).toMatch(/^[0-9a-f]{32}$/);
        expect(a.iv).not.toBe(b.iv);
        expect(a.encrypted).not.toBe(b.encrypted);
        expect(svc.decrypt(a.encrypted, a.iv, a.authTag)).toBe("JBSWY3DPEHPK3PXP");
    });

    it("rejects a modified ciphertext", async () => {
        const svc = await loadWithKey(KEY);
        const { encrypted, iv, authTag } = svc.encrypt("secret value");
        const flipped = (encrypted[0] === "0" ? "1" : "0") + encrypted.slice(1);
        expect(() => svc.decrypt(flipped, iv, authTag)).toThrow();
    });

    it("rejects a modified auth tag or IV", async () => {
        const svc = await loadWithKey(KEY);
        const { encrypted, iv, authTag } = svc.encrypt("secret value");
        const badTag = (authTag[0] === "0" ? "1" : "0") + authTag.slice(1);
        const badIv = (iv[0] === "0" ? "1" : "0") + iv.slice(1);
        expect(() => svc.decrypt(encrypted, iv, badTag)).toThrow();
        expect(() => svc.decrypt(encrypted, badIv, authTag)).toThrow();
    });

    it("rejects a truncated auth tag instead of accepting a weaker integrity check", async () => {
        const svc = await loadWithKey(KEY);
        const { encrypted, iv, authTag } = svc.encrypt("secret value");
        expect(() => svc.decrypt(encrypted, iv, authTag.slice(0, 8))).toThrow();
    });

    it("cannot decrypt with a different key", async () => {
        const first = await loadWithKey(KEY);
        const blob = first.encrypt("secret value");
        const second = await loadWithKey("cd".repeat(32));
        expect(() => second.decrypt(blob.encrypted, blob.iv, blob.authTag)).toThrow();
    });
});

describe("lib/email.ts normalizeEmail", () => {
    it("trims and lower-cases so differently-cased addresses match the same account", async () => {
        const { normalizeEmail } = await import("../email.js");
        expect(normalizeEmail("  Bro@Gmail.COM ")).toBe("bro@gmail.com");
        expect(normalizeEmail("bro@gmail.com")).toBe(normalizeEmail("BRO@gmail.com"));
    });
});
