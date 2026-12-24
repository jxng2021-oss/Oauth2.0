import { describe, it, expect, vi, beforeEach } from "vitest";
import crypto from "crypto";

/**
 * Unit coverage for the emailed step-up code that gates MFA enablement and passkey
 * registration/removal: security-verification.service.ts (hashed code in Redis, 10-minute TTL,
 * 5-attempt limit, single-use confirmation window scoped per user AND action) and its
 * controller's request/confirm validation.
 */

const store = vi.hoisted(() => new Map<string, { v: string; ttl: number }>());

vi.mock("../../lib/redis.js", () => ({
    redis: {
        setex: vi.fn(async (k: string, ttl: number, v: string) => {
            store.set(k, { v, ttl });
            return "OK";
        }),
        get: vi.fn(async (k: string) => store.get(k)?.v ?? null),
        del: vi.fn(async (k: string) => (store.delete(k) ? 1 : 0)),
    },
}));

vi.mock("../../email/email.service.js", () => ({
    emailService: { sendSecurityActionCode: vi.fn() },
}));

vi.mock("../../lib/prisma.js", () => ({
    prisma: { user: { findUnique: vi.fn() } },
}));

import { securityVerificationService } from "../security-verification.service.js";
import { securityVerificationController } from "../security-verification.controller.js";
import { emailService } from "../../email/email.service.js";
import { prisma } from "../../lib/prisma.js";

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

function sentCode(): string {
    const calls = (emailService.sendSecurityActionCode as any).mock.calls;
    return calls[calls.length - 1][1];
}

describe("securityVerificationService", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        store.clear();
    });

    it.each([
        ["mfa_enable", "enabling two-factor authentication"],
        ["passkey_register", "adding a passkey"],
        ["passkey_remove", "removing a passkey"],
    ] as const)(
        "requestCode(%s) stores a hashed 6-digit code for 10 minutes and emails it with the action label",
        async (action, label) => {
            await securityVerificationService.requestCode("u1", "a@b.co", action);

            const code = sentCode();
            expect(code).toMatch(/^\d{6}$/);
            expect(emailService.sendSecurityActionCode).toHaveBeenCalledWith("a@b.co", code, label);
            const entry = store.get(`security-otp:${action}:u1`)!;
            expect(entry.ttl).toBe(600);
            expect(JSON.parse(entry.v)).toEqual({ codeHash: sha256(code), attempts: 0 });
        }
    );

    it("verifyCode with no pending code fails with code_expired", async () => {
        await expect(securityVerificationService.verifyCode("u1", "mfa_enable", "123456")).rejects.toMatchObject({
            statusCode: 400,
            code: "code_expired",
        });
    });

    it("a correct code is single-use and opens a 15-minute verified window for that action only", async () => {
        await securityVerificationService.requestCode("u1", "a@b.co", "mfa_enable");
        const code = sentCode();

        await securityVerificationService.verifyCode("u1", "mfa_enable", code);

        expect(store.has("security-otp:mfa_enable:u1")).toBe(false);
        expect(store.get("security-otp-verified:mfa_enable:u1")).toEqual({ v: "1", ttl: 900 });
        await expect(securityVerificationService.verifyCode("u1", "mfa_enable", code)).rejects.toMatchObject({
            code: "code_expired",
        });
        // A different action is still not verified.
        await expect(securityVerificationService.consumeVerification("u1", "passkey_remove")).rejects.toMatchObject({
            statusCode: 403,
        });
    });

    it("a code issued for one action cannot confirm another action", async () => {
        await securityVerificationService.requestCode("u1", "a@b.co", "passkey_register");
        await expect(securityVerificationService.verifyCode("u1", "passkey_remove", sentCode())).rejects.toMatchObject({
            code: "code_expired",
        });
    });

    it("a wrong code increments attempts and keeps the code alive", async () => {
        await securityVerificationService.requestCode("u1", "a@b.co", "mfa_enable");
        const wrong = sentCode() === "000000" ? "000001" : "000000";

        await expect(securityVerificationService.verifyCode("u1", "mfa_enable", wrong)).rejects.toMatchObject({
            code: "invalid_code",
        });

        const entry = store.get("security-otp:mfa_enable:u1")!;
        expect(JSON.parse(entry.v).attempts).toBe(1);
        expect(entry.ttl).toBe(600);
    });

    it("the 5th wrong attempt burns the code, so even the right code no longer works", async () => {
        await securityVerificationService.requestCode("u1", "a@b.co", "mfa_enable");
        const code = sentCode();
        const wrong = code === "000000" ? "000001" : "000000";

        for (let i = 0; i < 4; i++) {
            await expect(securityVerificationService.verifyCode("u1", "mfa_enable", wrong)).rejects.toMatchObject({
                code: "invalid_code",
            });
        }
        await expect(securityVerificationService.verifyCode("u1", "mfa_enable", wrong)).rejects.toMatchObject({
            code: "too_many_attempts",
        });
        await expect(securityVerificationService.verifyCode("u1", "mfa_enable", code)).rejects.toMatchObject({
            code: "code_expired",
        });
    });

    it("consumeVerification fails without a confirmed code and succeeds exactly once after one", async () => {
        await expect(securityVerificationService.consumeVerification("u1", "mfa_enable")).rejects.toMatchObject({
            statusCode: 403,
            code: "verification_required",
        });

        store.set("security-otp-verified:mfa_enable:u1", { v: "1", ttl: 900 });
        await expect(securityVerificationService.consumeVerification("u1", "mfa_enable")).resolves.toBeUndefined();
        await expect(securityVerificationService.consumeVerification("u1", "mfa_enable")).rejects.toMatchObject({
            statusCode: 403,
        });
    });

    it("verification is per user — another user's confirmation does not unlock this user", async () => {
        store.set("security-otp-verified:mfa_enable:other", { v: "1", ttl: 900 });
        await expect(securityVerificationService.consumeVerification("u1", "mfa_enable")).rejects.toMatchObject({
            statusCode: 403,
        });
    });
});

describe("securityVerificationController", () => {
    function makeRes() {
        const res: any = {};
        res.json = vi.fn(() => res);
        return res;
    }

    beforeEach(() => {
        vi.clearAllMocks();
        store.clear();
    });

    it("request rejects an unknown action with 400 validation_error", async () => {
        const next = vi.fn();
        await securityVerificationController.request(
            { body: { action: "delete_account" }, user: { id: "u1" } } as any,
            makeRes(),
            next
        );
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400, code: "validation_error" }));
        expect(emailService.sendSecurityActionCode).not.toHaveBeenCalled();
    });

    it("request returns 404 when the user is gone", async () => {
        (prisma.user.findUnique as any).mockResolvedValue(null);
        const next = vi.fn();
        await securityVerificationController.request(
            { body: { action: "mfa_enable" }, user: { id: "u1" } } as any,
            makeRes(),
            next
        );
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404 }));
    });

    it("request emails the code to the account's own address, never one from the request body", async () => {
        (prisma.user.findUnique as any).mockResolvedValue({ email: "owner@b.co" });
        const res = makeRes();
        await securityVerificationController.request(
            { body: { action: "passkey_register", email: "attacker@x.io" }, user: { id: "u1" } } as any,
            res,
            vi.fn()
        );
        expect(prisma.user.findUnique).toHaveBeenCalledWith({ where: { id: "u1" }, select: { email: true } });
        expect(emailService.sendSecurityActionCode).toHaveBeenCalledWith(
            "owner@b.co",
            expect.any(String),
            "adding a passkey"
        );
        expect(res.json).toHaveBeenCalledWith({ message: "Verification code sent" });
    });

    it("confirm requires a 6-character code", async () => {
        const next = vi.fn();
        await securityVerificationController.confirm(
            { body: { action: "mfa_enable", code: "12" }, user: { id: "u1" } } as any,
            makeRes(),
            next
        );
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400, code: "validation_error" }));
    });

    it("confirm verifies the code for the authenticated user", async () => {
        await securityVerificationService.requestCode("u1", "a@b.co", "mfa_enable");
        const res = makeRes();
        await securityVerificationController.confirm(
            { body: { action: "mfa_enable", code: sentCode() }, user: { id: "u1" } } as any,
            res,
            vi.fn()
        );
        expect(res.json).toHaveBeenCalledWith({ message: "Verified" });
        expect(store.has("security-otp-verified:mfa_enable:u1")).toBe(true);
    });

    it("confirm passes a wrong-code error to next", async () => {
        await securityVerificationService.requestCode("u1", "a@b.co", "mfa_enable");
        const next = vi.fn();
        const wrong = sentCode() === "000000" ? "000001" : "000000";
        await securityVerificationController.confirm(
            { body: { action: "mfa_enable", code: wrong }, user: { id: "u1" } } as any,
            makeRes(),
            next
        );
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: "invalid_code" }));
    });
});
