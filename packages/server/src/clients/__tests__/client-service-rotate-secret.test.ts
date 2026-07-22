import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding TENANT-04 / Ticket SEC-002
 * (docs/security/MULTI-TENANCY-AUTHORIZATION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * The finding flagged that client.controller.ts's rotateSecret() performs no ownership check
 * before delegating to clientService.rotateSecret(), and that whether the service layer itself
 * enforces ownership was UNVERIFIED. This suite confirms it does: clientService.rotateSecret()
 * calls clientRepository.isOwner(clientId, userId) and rejects with 403 before ever touching the
 * client's secret, exactly matching the sibling isOwner checks used elsewhere in this file.
 */

vi.mock("../client.repository.js", () => ({
    clientRepository: {
        isOwner: vi.fn(),
        findByClientId: vi.fn(),
        updateSecret: vi.fn(),
    },
}));

import { clientService } from "../client.service.js";
import { clientRepository } from "../client.repository.js";

const CLIENT_ID = "client-1";
const OWNER_ID = "owner-1";
const OTHER_USER_ID = "other-user-1";

const CONFIDENTIAL_CLIENT = {
    id: CLIENT_ID,
    clientType: "CONFIDENTIAL",
    application: { ownerId: OWNER_ID },
};

describe("clientService.rotateSecret — ownership enforcement (SEC-002 / TENANT-04)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("rejects a non-owning user with 403 and never reads or rotates the secret", async () => {
        (clientRepository.isOwner as any).mockResolvedValue(false);

        await expect(clientService.rotateSecret(CLIENT_ID, OTHER_USER_ID)).rejects.toMatchObject({
            statusCode: 403,
        });

        expect(clientRepository.isOwner).toHaveBeenCalledWith(CLIENT_ID, OTHER_USER_ID);
        expect(clientRepository.findByClientId).not.toHaveBeenCalled();
        expect(clientRepository.updateSecret).not.toHaveBeenCalled();
    });

    it("allows the owning user and rotates the secret", async () => {
        (clientRepository.isOwner as any).mockResolvedValue(true);
        (clientRepository.findByClientId as any).mockResolvedValue(CONFIDENTIAL_CLIENT);
        (clientRepository.updateSecret as any).mockResolvedValue(undefined);

        const result = await clientService.rotateSecret(CLIENT_ID, OWNER_ID);

        expect(clientRepository.isOwner).toHaveBeenCalledWith(CLIENT_ID, OWNER_ID);
        expect(clientRepository.updateSecret).toHaveBeenCalledWith(CLIENT_ID, expect.any(String));
        expect(result.rawSecret).toEqual(expect.any(String));
        expect(result.client).toBe(CONFIDENTIAL_CLIENT);
    });

    it("checks ownership before checking client existence — a non-owner cannot use this endpoint to probe for client-ID existence via a different error code", async () => {
        (clientRepository.isOwner as any).mockResolvedValue(false);
        (clientRepository.findByClientId as any).mockResolvedValue(null);

        await expect(clientService.rotateSecret("does-not-exist", OTHER_USER_ID)).rejects.toMatchObject({
            statusCode: 403,
        });
    });

    it("still rejects PUBLIC clients (no secret to rotate) once ownership is confirmed", async () => {
        (clientRepository.isOwner as any).mockResolvedValue(true);
        (clientRepository.findByClientId as any).mockResolvedValue({ ...CONFIDENTIAL_CLIENT, clientType: "PUBLIC" });

        await expect(clientService.rotateSecret(CLIENT_ID, OWNER_ID)).rejects.toMatchObject({
            statusCode: 400,
        });
        expect(clientRepository.updateSecret).not.toHaveBeenCalled();
    });
});
