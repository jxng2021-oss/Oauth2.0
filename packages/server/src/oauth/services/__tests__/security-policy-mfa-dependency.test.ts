import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Regression coverage for Finding MFA-04 / Ticket SEC-031
 * (docs/security/AUTHENTICATION-SESSION-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Unit coverage for securityPolicyService.hasActiveRequiredMfaDependency — the new read-only
 * consultation added for mfa.service.ts's disableMfa (see mfa-disable-policy-gate.test.ts for
 * the wiring/integration side). Covers: a REQUIRED-policy Application with an active,
 * unexpired UserConsent blocks; an existing passkey is an accepted alternative and always
 * overrides the block; an expired or inactive consent does not count; and an OPTIONAL policy
 * (or an Application with mfaEnabled: false) never blocks.
 */

const { findFirst, countByUserId } = vi.hoisted(() => ({
    findFirst: vi.fn(),
    countByUserId: vi.fn(),
}));

vi.mock("../../../lib/prisma.js", () => ({
    prisma: { userConsent: { findFirst } },
}));

vi.mock("../../../passkeys/passkey.repository.js", () => ({
    passkeyRepository: { countByUserId },
}));

import { securityPolicyService } from "../security-policy.service.js";

const USER_ID = "user-1";

describe("securityPolicyService.hasActiveRequiredMfaDependency (SEC-031 / MFA-04)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        countByUserId.mockResolvedValue(0);
        findFirst.mockResolvedValue(null);
    });

    it("returns true when an active, unexpired consent exists for a REQUIRED-mfa Application and the user has no passkey", async () => {
        findFirst.mockResolvedValue({ id: "consent-1" });

        expect(await securityPolicyService.hasActiveRequiredMfaDependency(USER_ID)).toBe(true);
        expect(findFirst).toHaveBeenCalledWith({
            where: {
                userId: USER_ID,
                isActive: true,
                OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
                application: { mfaEnabled: true, mfaPolicy: "REQUIRED" },
            },
            select: { id: true },
        });
    });

    it("returns false when the user already has a passkey, regardless of any required-policy dependency", async () => {
        countByUserId.mockResolvedValue(1);
        findFirst.mockResolvedValue({ id: "consent-1" });

        expect(await securityPolicyService.hasActiveRequiredMfaDependency(USER_ID)).toBe(false);
        // Short-circuits before even querying consents, since a passkey already satisfies any
        // policy — no need to consult UserConsent at all.
        expect(findFirst).not.toHaveBeenCalled();
    });

    it("returns false when no matching active consent exists", async () => {
        findFirst.mockResolvedValue(null);

        expect(await securityPolicyService.hasActiveRequiredMfaDependency(USER_ID)).toBe(false);
    });
});
