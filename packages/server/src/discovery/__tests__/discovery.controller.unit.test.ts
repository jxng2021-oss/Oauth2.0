import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../clients/client.repository.js", () => ({
    clientRepository: { findByPublicClientId: vi.fn() },
}));

import { discoveryController } from "../discovery.controller.js";
import { discoveryRoutes } from "../discovery.routes.js";
import { clientRepository } from "../../clients/client.repository.js";
import { env } from "../../lib/env.js";

function call(query: Record<string, string> = {}) {
    const req: any = { query };
    const res: any = { json: vi.fn() };
    return { req, res };
}

describe("discoveryController.getConfiguration", () => {
    beforeEach(() => vi.clearAllMocks());

    it("without client_id publishes the endpoints but no jwks_uri and does not query clients", async () => {
        const { req, res } = call();
        await discoveryController.getConfiguration(req, res);

        expect(clientRepository.findByPublicClientId).not.toHaveBeenCalled();
        const body = res.json.mock.calls[0][0];
        const issuer = env.AUTH_SERVER_URL;
        expect(body.issuer).toBe(issuer);
        expect(body.authorization_endpoint).toBe(`${issuer}/oauth/authorize`);
        expect(body.token_endpoint).toBe(`${issuer}/oauth/token`);
        expect(body.userinfo_endpoint).toBe(`${issuer}/oauth/userinfo`);
        expect(body.revocation_endpoint).toBe(`${issuer}/oauth/revoke`);
        expect(body.code_challenge_methods_supported).toEqual(["S256"]);
        expect(body.response_types_supported).toEqual(["code"]);
        expect(body.token_endpoint_auth_methods_supported).toEqual(["client_secret_post", "none"]);
        expect(body).not.toHaveProperty("jwks_uri");
        expect(body).not.toHaveProperty("mfa_enabled");
        expect(body).not.toHaveProperty("passkeys_enabled");
    });

    it("resolves the public client_id to the internal row id for jwks_uri and surfaces enabled security toggles", async () => {
        (clientRepository.findByPublicClientId as any).mockResolvedValue({
            id: "row-123",
            application: { mfaEnabled: true, passkeysEnabled: true },
        });
        const { req, res } = call({ client_id: "public-abc" });
        await discoveryController.getConfiguration(req, res);

        expect(clientRepository.findByPublicClientId).toHaveBeenCalledWith("public-abc");
        const body = res.json.mock.calls[0][0];
        expect(body.jwks_uri).toBe(`${env.AUTH_SERVER_URL}/clients/row-123/keys/.well-known/jwks.json`);
        expect(body.mfa_enabled).toBe(true);
        expect(body.passkeys_enabled).toBe(true);
    });

    it("omits mfa_enabled / passkeys_enabled when the application has them off", async () => {
        (clientRepository.findByPublicClientId as any).mockResolvedValue({
            id: "row-123",
            application: { mfaEnabled: false, passkeysEnabled: false },
        });
        const { req, res } = call({ client_id: "public-abc" });
        await discoveryController.getConfiguration(req, res);

        const body = res.json.mock.calls[0][0];
        expect(body.jwks_uri).toContain("row-123");
        expect(body).not.toHaveProperty("mfa_enabled");
        expect(body).not.toHaveProperty("passkeys_enabled");
    });

    it("omits jwks_uri when the client_id does not resolve to a client", async () => {
        (clientRepository.findByPublicClientId as any).mockResolvedValue(null);
        const { req, res } = call({ client_id: "unknown" });
        await discoveryController.getConfiguration(req, res);

        expect(res.json.mock.calls[0][0]).not.toHaveProperty("jwks_uri");
    });

    it("is mounted at GET /.well-known/openid-configuration", () => {
        const layer = (discoveryRoutes as any).stack.find(
            (l: any) => l.route?.path === "/.well-known/openid-configuration"
        );
        expect(layer).toBeDefined();
        expect(layer.route.methods.get).toBe(true);
    });
});
