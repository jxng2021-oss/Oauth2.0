import { describe, it, expect, vi, beforeEach } from "vitest";
import crypto from "crypto";

/**
 * Regression coverage for Finding OAUTH-02 / Ticket SEC-007
 * (docs/security/OAUTH-OIDC-SECURITY-REVIEW.md, docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, consumeCode() read the AuthorizationCode row, ran validation (including PKCE),
 * and only afterward issued a *separate*, unconditional `update({ data: { used: true } })` with
 * no `WHERE used: false` guard and no transaction — a genuine TOCTOU race where two concurrent
 * redemption requests for the same code could both pass the `used` check before either write
 * committed. The fix replaces the unconditional update with a conditional
 * `updateMany({ where: { codeHash, used: false } })` and treats `count === 0` as the single
 * source of truth for "already used" — this is exactly the mechanism Postgres uses to guarantee
 * only one of two concurrent UPDATE ... WHERE statements against the same row can affect it.
 *
 * A real concurrent-request integration test would require a live Postgres instance with actual
 * row-level locking (not available in this sandboxed environment — see the sibling SEC-017/
 * SEC-003 migration scripts for the same constraint). This suite instead drives
 * prisma.authorizationCode.updateMany's mock to return count:1 for the "winning" call and
 * count:0 for the "losing" call — exactly what two real concurrent UPDATE...WHERE used:false
 * statements against the same Postgres row would produce — which validates the atomicity
 * contract the application code now relies on.
 */

vi.mock("../../../lib/prisma.js", () => ({
    prisma: {
        authorizationCode: {
            findUnique: vi.fn(),
            updateMany: vi.fn(),
        },
    },
}));

vi.mock("../../../lib/redis.js", () => ({
    redis: { get: vi.fn(), setex: vi.fn(), del: vi.fn() },
}));

vi.mock("../../../audit/audit.service.js", () => ({
    auditService: { logAuthCodeReplay: vi.fn() },
}));

import { authorizationCodeService } from "../authorization-code.service.js";
import { prisma } from "../../../lib/prisma.js";
import { auditService } from "../../../audit/audit.service.js";

const RAW_CODE = "raw-code-value";
const CODE_VERIFIER = "verifier-value-that-is-long-enough-for-pkce-1234567890";
const CODE_CHALLENGE = crypto.createHash("sha256").update(CODE_VERIFIER).digest("base64url");
const CLIENT_ID = "client-1";
const REDIRECT_URI = "https://app.example.com/callback";
const USER_ID = "user-1";

function storedRow(overrides: Partial<Record<string, unknown>> = {}) {
    return {
        codeHash: crypto.createHash("sha256").update(RAW_CODE).digest("hex"),
        oauthClientId: CLIENT_ID,
        userId: USER_ID,
        redirectUri: REDIRECT_URI,
        scope: "openid",
        codeChallenge: CODE_CHALLENGE,
        codeChallengeMethod: "S256",
        nonce: null,
        correlationId: null,
        ipAddress: null,
        userAgent: null,
        used: false,
        expiresAt: new Date(Date.now() + 60_000),
        ...overrides,
    };
}

function consume(ip = "203.0.113.1", userAgent = "test-agent") {
    return authorizationCodeService.consumeCode({
        rawCode: RAW_CODE,
        clientId: CLIENT_ID,
        redirectUri: REDIRECT_URI,
        codeVerifier: CODE_VERIFIER,
        ip,
        userAgent,
    });
}

describe("authorizationCodeService.consumeCode — atomic single-use consumption (SEC-007 / OAUTH-02)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (prisma.authorizationCode.findUnique as any).mockResolvedValue(storedRow());
    });

    it("a single redemption succeeds and flips the row atomically via a conditional updateMany", async () => {
        (prisma.authorizationCode.updateMany as any).mockResolvedValue({ count: 1 });

        const result = await consume();

        expect(result.userId).toBe(USER_ID);
        expect(prisma.authorizationCode.updateMany).toHaveBeenCalledWith({
            where: { codeHash: storedRow().codeHash, used: false },
            data: { used: true },
        });
        expect(auditService.logAuthCodeReplay).not.toHaveBeenCalled();
    });

    it("two concurrent redemption requests for the same code: exactly one succeeds, the other is rejected as a replay", async () => {
        // Simulates the real Postgres behavior of two concurrent `UPDATE ... WHERE used=false`
        // statements against the same row: exactly one affects a row (count:1), the other
        // affects zero (count:0), regardless of which request's earlier `findUnique` read saw
        // `used: false` (both did, in the real race this finding describes).
        (prisma.authorizationCode.updateMany as any)
            .mockResolvedValueOnce({ count: 1 })
            .mockResolvedValueOnce({ count: 0 });

        const [first, second] = await Promise.allSettled([consume(), consume()]);

        expect(first.status).toBe("fulfilled");
        expect(second.status).toBe("rejected");
        if (second.status === "rejected") {
            expect(second.reason).toMatchObject({ statusCode: 400, code: "invalid_grant" });
        }

        expect(auditService.logAuthCodeReplay).toHaveBeenCalledTimes(1);
        expect(auditService.logAuthCodeReplay).toHaveBeenCalledWith(
            USER_ID,
            CLIENT_ID,
            "203.0.113.1",
            "test-agent",
            undefined
        );
    });

    it("a code that was already used before it was even read is rejected the same way (count: 0), with no separate stale-read check needed", async () => {
        (prisma.authorizationCode.findUnique as any).mockResolvedValue(storedRow({ used: true }));
        (prisma.authorizationCode.updateMany as any).mockResolvedValue({ count: 0 });

        await expect(consume()).rejects.toMatchObject({ statusCode: 400, code: "invalid_grant" });
        expect(auditService.logAuthCodeReplay).toHaveBeenCalledTimes(1);
    });

    it("an expired code is rejected before the atomic update is even attempted", async () => {
        (prisma.authorizationCode.findUnique as any).mockResolvedValue(
            storedRow({ expiresAt: new Date(Date.now() - 1000) })
        );

        await expect(consume()).rejects.toMatchObject({ statusCode: 400, code: "invalid_grant" });
        expect(prisma.authorizationCode.updateMany).not.toHaveBeenCalled();
    });

    it("a PKCE mismatch is rejected before the atomic update is even attempted", async () => {
        await expect(
            authorizationCodeService.consumeCode({
                rawCode: RAW_CODE,
                clientId: CLIENT_ID,
                redirectUri: REDIRECT_URI,
                codeVerifier: "wrong-verifier",
            })
        ).rejects.toMatchObject({ statusCode: 400, code: "invalid_grant" });
        expect(prisma.authorizationCode.updateMany).not.toHaveBeenCalled();
    });
});
