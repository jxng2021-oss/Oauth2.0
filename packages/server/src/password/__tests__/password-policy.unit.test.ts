import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "crypto";

/**
 * Unit coverage for the password policy in password.service.ts: each rejection rule in the
 * order validate() applies them (length, banned words / personal info, repeats and
 * sequences, entropy), and the HIBP breach check's k-anonymity request, breach-count parsing
 * and fail-open behaviour on an HTTP error, a network error and a 2-second timeout. Outbound
 * fetch is mocked; no real network calls are made.
 */

import { passwordValidator, PasswordValidator } from "../password.service.js";

const STRONG = "Xk9$vTqzM4pL#eR7wB2n";
const originalFetch = global.fetch;

function sha1Upper(v: string) {
    return crypto.createHash("sha1").update(v).digest("hex").toUpperCase();
}

describe("PasswordValidator.validate", () => {
    let errSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        global.fetch = vi.fn(async () => ({ ok: true, status: 200, text: async () => "" })) as any;
        errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        global.fetch = originalFetch;
        errSpy.mockRestore();
        vi.useRealTimers();
    });

    it("accepts a long, varied password not present in any breach", async () => {
        await expect(passwordValidator.validate(STRONG, ["alice@example.com", "alice"])).resolves.toEqual({
            isValid: true,
        });
    });

    it("rejects passwords shorter than 10 characters without a network call", async () => {
        await expect(passwordValidator.validate("Xk9$vTq#e")).resolves.toEqual({
            isValid: false,
            reason: "Password must be at least 10 characters.",
        });
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it.each(["MyPassword$9xZq", "WELCOME#xk9Zq!m", "zq#Authcore9Xk!", "xQ!9qwertyZm#"])(
        "rejects %s because it contains a banned word (case-insensitive)",
        async (pw) => {
            const result = await passwordValidator.validate(pw);
            expect(result).toEqual({
                isValid: false,
                reason: "Password contains too many common words or personal info",
            });
        }
    );

    it("rejects a password containing the user's own username or email, case-insensitively", async () => {
        const r1 = await passwordValidator.validate("Zq#9ALICEmX!kv", ["alice@example.com", "alice"]);
        const r2 = await passwordValidator.validate("x#Alice@Example.com9", ["alice@example.com"]);
        expect(r1.isValid).toBe(false);
        expect(r2.isValid).toBe(false);
    });

    it("ignores empty personal-info entries rather than matching everything", async () => {
        await expect(passwordValidator.validate(STRONG, ["", "nobody"])).resolves.toEqual({ isValid: true });
    });

    it("rejects four or more identical characters in a row", async () => {
        const r = await passwordValidator.validate("Zq#9xMMMMkv!Lp");
        expect(r).toEqual({
            isValid: false,
            reason: "Password contains a predictable sequence or too many repeating characters.",
        });
    });

    it.each(["Zq#9xKlmnv!Lp", "Zq#9x987v!LpW", "Zq#9xzyxv!LpW"])(
        "rejects the ascending/descending run in %s",
        async (pw) => {
            const r = await passwordValidator.validate(pw);
            expect(r.reason).toBe("Password contains a predictable sequence or too many repeating characters.");
        }
    );

    it("allows three identical characters (the repeat rule starts at four)", async () => {
        await expect(passwordValidator.validate("Xk9$vTTTzM4pL#eR7wB2n")).resolves.toEqual({ isValid: true });
    });

    it("rejects a low-entropy password (only lowercase letters, 10 chars)", async () => {
        const r = await passwordValidator.validate("zqxmvkwrpt");
        expect(r).toEqual({ isValid: false, reason: "Password is too simple. Try adding more variety or length." });
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it("rejects an all-digit password that passes the sequence checks as too simple", async () => {
        const r = await passwordValidator.validate("9081726354");
        expect(r.reason).toBe("Password is too simple. Try adding more variety or length.");
    });

    it("queries HIBP with only the 5-char SHA-1 prefix and reports the breach count when the suffix matches", async () => {
        const hash = sha1Upper(STRONG);
        global.fetch = vi.fn(async () => ({
            ok: true,
            status: 200,
            text: async () =>
                `0000000000000000000000000000000000A:3\n${hash.slice(5)}:4242\nFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF:1`,
        })) as any;

        const r = await passwordValidator.validate(STRONG);

        expect(r).toEqual({
            isValid: false,
            reason: "This password appeared in 4242 data breaches. Choose something unique.",
        });
        const [url, init] = (global.fetch as any).mock.calls[0];
        expect(url).toBe(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`);
        expect(url).not.toContain(hash.slice(5));
        expect(init.signal).toBeInstanceOf(AbortSignal);
    });

    it("fails open (accepts) but logs when HIBP returns an HTTP error", async () => {
        global.fetch = vi.fn(async () => ({
            ok: false,
            status: 503,
            statusText: "Service Unavailable",
            text: async () => "",
        })) as any;
        await expect(passwordValidator.validate(STRONG)).resolves.toEqual({ isValid: true });
        expect(errSpy).toHaveBeenCalledWith("HIBP breach check failed: unexpected status 503 Service Unavailable");
    });

    it("fails open but logs when the request throws", async () => {
        global.fetch = vi.fn(async () => {
            throw new Error("ENOTFOUND");
        }) as any;
        await expect(passwordValidator.validate(STRONG)).resolves.toEqual({ isValid: true });
        expect(errSpy).toHaveBeenCalledWith("HIBP breach check failed:", "ENOTFOUND");
    });

    it("logs a non-Error rejection value as-is", async () => {
        global.fetch = vi.fn(async () => {
            throw "weird";
        }) as any;
        await expect(passwordValidator.validate(STRONG)).resolves.toEqual({ isValid: true });
        expect(errSpy).toHaveBeenCalledWith("HIBP breach check failed:", "weird");
    });

    it("aborts the breach check after 2 seconds and fails open", async () => {
        vi.useFakeTimers();
        global.fetch = vi.fn(
            (_url: string, init: { signal: AbortSignal }) =>
                new Promise((_resolve, reject) => {
                    init.signal.addEventListener("abort", () => reject(new Error("This operation was aborted")));
                })
        ) as any;

        const pending = passwordValidator.validate(STRONG);
        await vi.advanceTimersByTimeAsync(1999);
        expect(errSpy).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);

        await expect(pending).resolves.toEqual({ isValid: true });
        expect(errSpy).toHaveBeenCalledWith("HIBP breach check failed:", "This operation was aborted");
    });

    it("a fresh validator instance defaults to no personal-info inputs", async () => {
        await expect(new PasswordValidator().validate(STRONG)).resolves.toEqual({ isValid: true });
    });
});
