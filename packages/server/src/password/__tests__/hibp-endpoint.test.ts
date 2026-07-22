import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import crypto from "crypto";
import { passwordValidator } from "../password.service.js";

/**
 * Regression coverage for Finding AUTH-02 / Ticket SEC-023
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, checkPwned fetched `https://pwnedpassword.com${prefix}` — a nonexistent host.
 * Every call failed, was caught, and silently returned isPwned:false, so the breach-check
 * control never actually ran despite appearing wired in. This suite mocks global.fetch to
 * (1) assert the corrected URL shape (`https://api.pwnedpasswords.com/range/{prefix}`) is what
 * gets requested, and (2) confirm a password whose SHA-1 suffix is present in a HIBP-shaped
 * response is correctly reported as breached (isPwned:true) — the ticket's own required test,
 * done without depending on a real corpus entry or live network access in CI.
 */

const originalFetch = global.fetch;

// A password that passes every synchronous check (length/patterns/sequences/entropy) so
// validate() actually reaches the network-dependent breach check being tested here.
const STRONG_LOOKING_PASSWORD = "Xk9$vTqzM4pL#eR7wB2n";

function sha1Upper(value: string): string {
    return crypto.createHash("sha1").update(value).digest("hex").toUpperCase();
}

describe("HIBP breach-check endpoint (SEC-023 / AUTH-02)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    afterAll(() => {
        global.fetch = originalFetch;
    });

    it("requests the corrected HIBP k-anonymity range API, not the old malformed host", async () => {
        const hash = sha1Upper(STRONG_LOOKING_PASSWORD);
        const prefix = hash.slice(0, 5);

        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            text: async () => "",
        }) as any;

        await passwordValidator.validate(STRONG_LOOKING_PASSWORD, []);

        expect(global.fetch).toHaveBeenCalledWith(
            `https://api.pwnedpasswords.com/range/${prefix}`,
            expect.anything()
        );
    });

    it("correctly identifies a breached password (isPwned:true) from a HIBP-shaped response", async () => {
        const hash = sha1Upper(STRONG_LOOKING_PASSWORD);
        const suffix = hash.slice(5);

        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            // Real HIBP range responses are newline-separated SUFFIX:COUNT lines.
            text: async () => `AAAA111111111111111111111111111111:3\n${suffix}:42\nBBBB222222222222222222222222222222:1`,
        }) as any;

        const result = await passwordValidator.validate(STRONG_LOOKING_PASSWORD, []);

        expect(result.isValid).toBe(false);
        expect(result.reason).toContain("42");
        expect(result.reason).toContain("breaches");
    });

    it("still fails open (isValid:true from the breach-check step) when the HIBP API is unreachable, and logs the failure", async () => {
        const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        global.fetch = vi.fn().mockRejectedValue(new Error("network unreachable"));

        const result = await passwordValidator.validate(STRONG_LOOKING_PASSWORD, []);

        expect(result.isValid).toBe(true);
        expect(consoleErrorSpy).toHaveBeenCalled();

        consoleErrorSpy.mockRestore();
    });

    it("fails open and logs when HIBP returns a non-2xx status", async () => {
        const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
        global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 503, statusText: "Service Unavailable" }) as any;

        const result = await passwordValidator.validate(STRONG_LOOKING_PASSWORD, []);

        expect(result.isValid).toBe(true);
        expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining("503"));

        consoleErrorSpy.mockRestore();
    });

    it("a password whose suffix is absent from the HIBP response is correctly reported as not breached", async () => {
        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            text: async () => "AAAA111111111111111111111111111111:3\nBBBB222222222222222222222222222222:1",
        }) as any;

        const result = await passwordValidator.validate(STRONG_LOOKING_PASSWORD, []);

        expect(result.isValid).toBe(true);
    });
});
