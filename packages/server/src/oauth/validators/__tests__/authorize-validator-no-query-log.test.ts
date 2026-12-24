import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * Regression coverage for Finding OAUTH-14 / Ticket SEC-016
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, authorize.validator.ts unconditionally logged the full raw query object
 * (including PKCE code_challenge, state, nonce) to stdout on every /oauth/authorize request.
 * This suite has two layers: a source-level regression guard against the log line ever coming
 * back, and a behavioral test spying on console.log through a real validate() call.
 */

vi.mock("../../../clients/client.repository.js", () => ({
    clientRepository: { findByPublicClientId: vi.fn() },
}));

vi.mock("../../../clients/client.service.js", () => ({
    clientService: { validateRedirectUri: vi.fn() },
}));

import { authorizeValidator } from "../authorize.validator.js";
import { clientRepository } from "../../../clients/client.repository.js";

describe("authorize.validator.ts — no full-query console.log (SEC-016 / OAUTH-14)", () => {
    it("the source file contains no console.log call at all", () => {
        const source = readFileSync(join(__dirname, "..", "authorize.validator.ts"), "utf-8");
        expect(source).not.toMatch(/console\.log/);
    });

    describe("behavioral: a real validate() call never logs the query", () => {
        let logSpy: ReturnType<typeof vi.spyOn>;

        beforeEach(() => {
            vi.clearAllMocks();
            logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
            (clientRepository.findByPublicClientId as any).mockResolvedValue({
                enabled: true,
                clientType: "PUBLIC",
                pkceRequired: true,
                allowedScopes: "openid profile email offline_access",
                application: { isActive: true },
            });
        });

        afterEach(() => {
            logSpy.mockRestore();
        });

        it("a successful validate() call produces no console.log output", async () => {
            await authorizeValidator.validate({
                client_id: "client-1",
                redirect_uri: "https://app.example.com/callback",
                response_type: "code",
                state: "secret-state-value",
                code_challenge: "secret-code-challenge-value",
                code_challenge_method: "S256",
                scope: "openid",
                nonce: "secret-nonce-value",
            });

            expect(logSpy).not.toHaveBeenCalled();
        });

        it("a failing validate() call (missing params) still produces no console.log output", async () => {
            await expect(authorizeValidator.validate({ client_id: "client-1" })).rejects.toMatchObject({
                statusCode: 400,
            });

            expect(logSpy).not.toHaveBeenCalled();
        });
    });
});
