import "dotenv/config";
import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding CRYPTO-08 / Ticket SEC-020
 * (docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, getKeyForSigning's explicit-kid path delegated straight to
 * findByKidWithDecryptedKey(kid), which looks up a key by kid alone with no oauthClientId
 * filter — unlike the standard getActiveKey selection path. A caller passing Client A's id
 * alongside Client B's kid would have received Client B's decrypted private signing key. No
 * exploitable caller of this path was found during the audit (getKeyForSigning has zero
 * current callers anywhere in the codebase), but the ticket calls for the defense-in-depth
 * check regardless of caller-trust assumptions. This suite drives the ticket's own required
 * test directly: getKeyForSigning(clientA_id, clientB_kid) must be rejected.
 */

vi.mock("../key.repository.js", () => ({
    keyRepository: {
        findByKidWithDecryptedKey: vi.fn(),
        findActiveWithDecryptedKey: vi.fn(),
        generateAndStore: vi.fn(),
    },
}));

import { keyService } from "../key.service.js";
import { keyRepository } from "../key.repository.js";

const CLIENT_A = "client-a";
const CLIENT_B = "client-b";
const CLIENT_B_KID = "kid-belonging-to-client-b";

describe("keyService.getKeyForSigning — ownership check on the explicit-kid path (SEC-020 / CRYPTO-08)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("rejects a kid that belongs to a different client than the one requested", async () => {
        (keyRepository.findByKidWithDecryptedKey as any).mockResolvedValue({
            kid: CLIENT_B_KID,
            oauthClientId: CLIENT_B,
            decryptedPrivateKey: "client-b-private-key-pem",
        });

        await expect(keyService.getKeyForSigning(CLIENT_A, CLIENT_B_KID)).rejects.toMatchObject({
            statusCode: 404,
        });
    });

    it("does not distinguish a cross-client kid from a genuinely unknown one (no ownership leak via a different error code)", async () => {
        (keyRepository.findByKidWithDecryptedKey as any).mockResolvedValue({
            kid: CLIENT_B_KID,
            oauthClientId: CLIENT_B,
            decryptedPrivateKey: "client-b-private-key-pem",
        });
        const crossClientError = await keyService.getKeyForSigning(CLIENT_A, CLIENT_B_KID).catch((e) => e);

        (keyRepository.findByKidWithDecryptedKey as any).mockResolvedValue(null);
        const unknownKidError = await keyService.getKeyForSigning(CLIENT_A, "does-not-exist").catch((e) => e);

        expect(crossClientError.statusCode).toBe(unknownKidError.statusCode);
        expect(crossClientError.code).toBe(unknownKidError.code);
    });

    it("allows a kid that genuinely belongs to the requested client", async () => {
        (keyRepository.findByKidWithDecryptedKey as any).mockResolvedValue({
            kid: "kid-belonging-to-client-a",
            oauthClientId: CLIENT_A,
            decryptedPrivateKey: "client-a-private-key-pem",
        });

        const result = await keyService.getKeyForSigning(CLIENT_A, "kid-belonging-to-client-a");
        expect(result.oauthClientId).toBe(CLIENT_A);
    });
});
