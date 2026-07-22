import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Regression coverage for Finding SESSION-02 (part 1) / Ticket SEC-045
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, resolveAppType() prioritized the client-supplied x-app-type header over
 * origin-based inference — a script running on one app's origin (e.g. accounts, the
 * lowest-privileged of the three) could set this header to "admin" and have the server select
 * and act against the admin app's cookie for that request. This suite drives the ticket's own
 * required test: from an authenticated accounts-app session (real accounts Origin), a request
 * carrying x-app-type: admin is now resolved as "accounts", not "admin", regardless of header
 * content — plus confirms Referer-based fallback, the accounts/unknown-origin default, and the
 * transition-period mismatch-logging requirement.
 */

vi.mock("../env.js", () => ({
    env: {
        ACCOUNTS_URL: "http://localhost:3000",
        CONSOLE_URL: "http://localhost:3001",
        ADMIN_URL: "http://localhost:3003",
        OAUTH_URL: "http://localhost:3002",
    },
}));

import { resolveAppType } from "../app-type.js";

function fakeReq(headers: Record<string, string>): any {
    return { headers };
}

describe("resolveAppType is origin-authoritative, not header-authoritative (SEC-045 / SESSION-02)", () => {
    let warnSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        warnSpy.mockRestore();
    });

    it("ticket's required test: an accounts-origin request with x-app-type: admin resolves as accounts, not admin", () => {
        const req = fakeReq({ origin: "http://localhost:3000", "x-app-type": "admin" });

        expect(resolveAppType(req)).toBe("accounts");
    });

    it("a console-origin request with x-app-type: accounts still resolves as console (header cannot downgrade either)", () => {
        const req = fakeReq({ origin: "http://localhost:3001", "x-app-type": "accounts" });

        expect(resolveAppType(req)).toBe("console");
    });

    it("an admin-origin request is correctly resolved as admin (origin inference itself still works)", () => {
        const req = fakeReq({ origin: "http://localhost:3003" });

        expect(resolveAppType(req)).toBe("admin");
    });

    it("falls back to Referer when Origin is absent", () => {
        const req = fakeReq({ referer: "http://localhost:3001/some/page?query=1" });

        expect(resolveAppType(req)).toBe("console");
    });

    it("an unrecognized/attacker-controlled origin falls back to the safe accounts default, ignoring any header", () => {
        const req = fakeReq({ origin: "https://evil.example.com", "x-app-type": "admin" });

        expect(resolveAppType(req)).toBe("accounts");
    });

    it("no Origin/Referer at all falls back to the safe accounts default", () => {
        expect(resolveAppType(fakeReq({}))).toBe("accounts");
    });

    it("logs a mismatch warning during the transition period when the header disagrees with origin-based inference", () => {
        resolveAppType(fakeReq({ origin: "http://localhost:3000", "x-app-type": "admin" }));

        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("[app-type-header-origin-mismatch]"));
    });

    it("does not warn when the header agrees with origin-based inference", () => {
        resolveAppType(fakeReq({ origin: "http://localhost:3000", "x-app-type": "accounts" }));

        expect(warnSpy).not.toHaveBeenCalled();
    });
});
