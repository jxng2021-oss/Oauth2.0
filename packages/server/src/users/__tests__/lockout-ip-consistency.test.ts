import { describe, it, expect, vi, beforeEach } from "vitest";
import bcrypt from "bcrypt";

/**
 * Regression coverage for Finding AUTH-05 / Ticket SEC-025
 * (docs/security/SECURITY-REMEDIATION-BACKLOG.md).
 *
 * Before the fix, account lockout triggered after 5 failed attempts regardless of source IP —
 * an attacker who knew only a victim's email could distribute 5 guesses across 5 different IPs
 * (staying under the 10 req/60s per-IP rate limiter the whole time) and lock the victim out just
 * as easily as if all 5 attempts came from the victim's own single device. This suite drives the
 * ticket's own required scenario: repeated wrong passwords for the same account from multiple
 * simulated IPs must face a materially higher bar than the current single-source behavior.
 */

vi.mock("../user.repository.js", () => ({
    userRepository: {
        findByEmail: vi.fn(),
        incrementFailedLogins: vi.fn(),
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
import { auditService } from "../../audit/audit.service.js";
import { metricsService } from "../../metrics/metrics.service.js";

const USER_ID = "user-1";
const VICTIM_EMAIL = "victim@example.com";
const WRONG_PASSWORD = "totally-wrong-password";

/** Simulates the real incrementFailedLogins behavior: appends the IP and bumps the counter. */
function buildStatefulIncrementMock(store: { attempts: number; ips: string[] }) {
    return vi.fn(async (_id: string, ip?: string) => {
        store.attempts += 1;
        if (ip) store.ips.push(ip);
        return {
            id: USER_ID,
            failedLoginAttempts: store.attempts,
            failedLoginIps: [...store.ips],
        };
    });
}

async function attemptLogin(email: string, ip: string, passwordHash: string) {
    (userRepository.findByEmail as any).mockResolvedValue({
        id: USER_ID,
        email,
        passwordHash,
        isActive: true,
        lockedUntil: null,
    });

    try {
        await userServices.validateCredentials(email, WRONG_PASSWORD, ip);
        return "unexpected_success";
    } catch (err: any) {
        return err.code as string;
    }
}

describe("Account lockout — device/IP-consistency signal (SEC-025 / AUTH-05)", () => {
    let realHash: string;

    beforeEach(async () => {
        vi.clearAllMocks();
        metricsService.reset();
        realHash = await bcrypt.hash("the-real-password", 4);
    });

    it("baseline (single source IP): locks out at the normal 5th failed attempt — unchanged legitimate-user behavior", async () => {
        const store = { attempts: 0, ips: [] as string[] };
        (userRepository.incrementFailedLogins as any).mockImplementation(buildStatefulIncrementMock(store));

        const results: string[] = [];
        for (let i = 0; i < 5; i++) {
            results.push(await attemptLogin(VICTIM_EMAIL, "203.0.113.1", realHash));
        }

        expect(results.slice(0, 4)).toEqual([
            "invalid_credentials",
            "invalid_credentials",
            "invalid_credentials",
            "invalid_credentials",
        ]);
        expect(results[4]).toBe("account_locked");
        expect(userRepository.lockAccount).toHaveBeenCalledTimes(1);
        expect(auditService.logAccountLocked).toHaveBeenCalledWith(
            USER_ID,
            "203.0.113.1",
            undefined,
            expect.objectContaining({ pattern: "single-source", distinctIpCount: 1 })
        );
        expect(metricsService.getMetrics().accountLockoutsSingleSource).toBe(1);
        expect(metricsService.getMetrics().accountLockoutsDistributed).toBe(0);
    });

    it("distributed attacker (one guess per IP, from a source with no prior relationship to the account): does NOT lock out at attempt 5 — the ticket's required scenario", async () => {
        const store = { attempts: 0, ips: [] as string[] };
        (userRepository.incrementFailedLogins as any).mockImplementation(buildStatefulIncrementMock(store));

        const simulatedIps = ["198.51.100.1", "198.51.100.2", "198.51.100.3", "198.51.100.4", "198.51.100.5"];
        const results: string[] = [];
        for (const ip of simulatedIps) {
            results.push(await attemptLogin(VICTIM_EMAIL, ip, realHash));
        }

        // All 5 distributed attempts fail normally — none trigger a lockout, unlike the
        // single-source baseline above. This is the materially higher bar the ticket requires.
        expect(results.every((r) => r === "invalid_credentials")).toBe(true);
        expect(userRepository.lockAccount).not.toHaveBeenCalled();
    });

    it("distributed attacker eventually locks out once the 3x distributed threshold is reached", async () => {
        const store = { attempts: 0, ips: [] as string[] };
        (userRepository.incrementFailedLogins as any).mockImplementation(buildStatefulIncrementMock(store));

        let lastResult = "";
        for (let i = 0; i < 15; i++) {
            lastResult = await attemptLogin(VICTIM_EMAIL, `198.51.100.${i + 1}`, realHash);
        }

        expect(lastResult).toBe("account_locked");
        expect(userRepository.lockAccount).toHaveBeenCalledTimes(1);
        expect(auditService.logAccountLocked).toHaveBeenCalledWith(
            USER_ID,
            expect.any(String),
            undefined,
            expect.objectContaining({ pattern: "distributed", failedAttempts: 15 })
        );
        expect(metricsService.getMetrics().accountLockoutsDistributed).toBe(1);
        expect(metricsService.getMetrics().accountLockoutsSingleSource).toBe(0);
    });

    it("a mix of mostly-single-IP with one stray different IP is still treated as a distributed pattern (>= 2 distinct IPs is the trigger, not a majority vote)", async () => {
        const store = { attempts: 0, ips: [] as string[] };
        (userRepository.incrementFailedLogins as any).mockImplementation(buildStatefulIncrementMock(store));

        // 4 attempts from the victim's own IP, then 1 from an attacker's IP — still only 5 total,
        // matching the old flat threshold, but must NOT lock out yet since a second distinct IP
        // is now present.
        for (const ip of ["203.0.113.1", "203.0.113.1", "203.0.113.1", "203.0.113.1", "198.51.100.9"]) {
            await attemptLogin(VICTIM_EMAIL, ip, realHash);
        }

        expect(userRepository.lockAccount).not.toHaveBeenCalled();
    });
});
