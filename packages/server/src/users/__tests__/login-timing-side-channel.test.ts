import { describe, it, expect, vi, beforeEach } from "vitest";
import bcrypt from "bcrypt";

/**
 * Regression coverage for Finding AUTH-06 / Ticket SEC-026
 * (docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * NOTE ON METHODOLOGY: unlike every other test in this repo, this is a *statistical timing*
 * test, not a pure functional one — it measures real wall-clock latency across bcrypt-cost-12
 * comparisons (deliberately NOT mocking bcrypt, since the whole point is to measure its actual
 * cost), which makes it inherently slower (each trial genuinely runs a ~100-300ms bcrypt
 * operation) and, in principle, more susceptible to machine-load noise than the rest of the
 * suite. The assertion is intentionally generous (a ratio bound, not near-equality) to stay
 * robust against that noise while still meaningfully catching the actual regression this ticket
 * fixes: before the fix, the not-found branch returned in well under 1ms (no bcrypt call at
 * all), against ~100-300ms for the wrong-password branch — a two-orders-of-magnitude gap that
 * this test's bound would reliably fail on. After the fix, both branches run a real bcrypt
 * comparison and land within the same order of magnitude.
 *
 * Before the fix: user.service.ts's "user not found" branch returned immediately with no
 * bcrypt.compare call at all, while the "wrong password" branch always ran a real comparison —
 * a measurable, exploitable latency gap an attacker could use to enumerate valid email
 * addresses via response-timing analysis alone, without ever seeing a different response body.
 */

vi.mock("../user.repository.js", () => ({
    userRepository: {
        findByEmail: vi.fn(),
        incrementFailedLogins: vi.fn().mockResolvedValue({ failedLoginAttempts: 1, failedLoginIps: [] }),
        lockAccount: vi.fn(),
        resetFailedLogin: vi.fn(),
    },
}));

vi.mock("../../audit/audit.service.js", () => ({
    auditService: {
        logAccountLocked: vi.fn(),
        logAccountUnlocked: vi.fn(),
        logLoginFailed: vi.fn(),
    },
}));

import { userServices } from "../user.service.js";
import { userRepository } from "../user.repository.js";

const TRIALS = 8;
const WRONG_PASSWORD = "definitely-not-the-real-password";

async function timeIt(fn: () => Promise<unknown>): Promise<number> {
    const start = process.hrtime.bigint();
    try {
        await fn();
    } catch {
        // Both branches under test throw AppError — that's expected, only timing matters here.
    }
    const end = process.hrtime.bigint();
    return Number(end - start) / 1_000_000; // ms
}

describe("Login timing side-channel — not-found vs. wrong-password latency (SEC-026 / AUTH-06)", () => {
    let realUserHash: string;

    beforeEach(async () => {
        vi.clearAllMocks();
        (userRepository.incrementFailedLogins as any).mockResolvedValue({ failedLoginAttempts: 1, failedLoginIps: [] });
        // A real bcrypt hash at the same cost factor (12) the production code uses — this is
        // what the "wrong password" branch's genuine bcrypt.compare runs against.
        realUserHash = await bcrypt.hash("the-actual-real-password", 12);
    }, 15_000);

    it("the not-found branch's latency is within the same order of magnitude as the wrong-password branch — not near-instant", async () => {
        const notFoundTimes: number[] = [];
        const wrongPasswordTimes: number[] = [];

        for (let i = 0; i < TRIALS; i++) {
            (userRepository.findByEmail as any).mockResolvedValueOnce(null);
            notFoundTimes.push(
                await timeIt(() => userServices.validateCredentials("does-not-exist@example.com", WRONG_PASSWORD))
            );

            (userRepository.findByEmail as any).mockResolvedValueOnce({
                id: "user-1",
                email: "victim@example.com",
                passwordHash: realUserHash,
                isActive: true,
                lockedUntil: null,
            });
            wrongPasswordTimes.push(
                await timeIt(() => userServices.validateCredentials("victim@example.com", WRONG_PASSWORD))
            );
        }

        const mean = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
        const notFoundMean = mean(notFoundTimes);
        const wrongPasswordMean = mean(wrongPasswordTimes);

        // Both branches must be genuinely running bcrypt (cost 12 is reliably >20ms even on
        // fast/loaded CI hardware) — this alone catches the core regression (a near-zero-cost
        // not-found branch) independent of the ratio check below.
        expect(notFoundMean).toBeGreaterThan(20);

        // Generous ratio bound (0.4x–2.5x) — robust to machine-load noise while still failing
        // hard on the pre-fix behavior, where notFoundMean was ~100-1000x smaller than
        // wrongPasswordMean, not merely 2-3x.
        const ratio = notFoundMean / wrongPasswordMean;
        expect(ratio).toBeGreaterThan(0.4);
        expect(ratio).toBeLessThan(2.5);
    }, 30_000);

    it("the dummy comparison on the not-found path never uses a real user's password hash (fixed placeholder only)", async () => {
        const compareSpy = vi.spyOn(bcrypt, "compare");

        (userRepository.findByEmail as any).mockResolvedValueOnce(null);
        await expect(
            userServices.validateCredentials("does-not-exist@example.com", WRONG_PASSWORD)
        ).rejects.toMatchObject({
            statusCode: 401,
        });

        expect(compareSpy).toHaveBeenCalledTimes(1);
        const [, comparedHash] = compareSpy.mock.calls[0];
        expect(comparedHash).not.toBe(realUserHash);

        compareSpy.mockRestore();
    }, 15_000);
});
