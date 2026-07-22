import { describe, it, expect } from "vitest";
import { appCookiePath } from "../app-type.js";

/**
 * Regression coverage for Finding SESSION-02 (part 2) / Ticket SEC-046
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Confirms appCookiePath's mapping: admin is scoped to /internal-admin (the real browser-enforced
 * isolation this ticket adds), console/accounts remain "/" unchanged (the ticket's own accepted
 * "at minimum" partial-mitigation scope).
 */
describe("appCookiePath (SEC-046 / SESSION-02)", () => {
    it("scopes admin cookies to /internal-admin", () => {
        expect(appCookiePath("admin")).toBe("/internal-admin");
    });

    it("leaves console cookies at / (unchanged)", () => {
        expect(appCookiePath("console")).toBe("/");
    });

    it("leaves accounts cookies at / (unchanged)", () => {
        expect(appCookiePath("accounts")).toBe("/");
    });
});
