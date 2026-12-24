import { describe, it, expect, vi, beforeEach } from "vitest";
import crypto from "crypto";

/**
 * Unit coverage for email/verification.controller.ts — issuing an email-verification link
 * (only the sha256 of the token is stored; prior unused tokens are invalidated) and consuming
 * it (unknown / used / expired tokens rejected; a valid token marks the token used and the
 * user verified in one transaction).
 */

vi.mock("../../lib/prisma.js", () => ({
    prisma: {
        verificationToken: {
            deleteMany: vi.fn(),
            create: vi.fn(),
            findUnique: vi.fn(),
            update: vi.fn((a: any) => ({ op: "token.update", a })),
        },
        user: { update: vi.fn((a: any) => ({ op: "user.update", a })) },
        $transaction: vi.fn(),
    },
}));

vi.mock("../email.service.js", () => ({
    emailService: { SendVerificationEmail: vi.fn() },
}));

vi.mock("../../users/user.repository.js", () => ({
    userRepository: { findById: vi.fn() },
}));

import { verficationController } from "../verification.controller.js";
import { prisma } from "../../lib/prisma.js";
import { emailService } from "../email.service.js";
import { userRepository } from "../../users/user.repository.js";

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

function makeRes() {
    const res: any = {};
    res.json = vi.fn(() => res);
    return res;
}

describe("verficationController.sendVerification", () => {
    beforeEach(() => vi.clearAllMocks());

    it("returns 404 when the user no longer exists", async () => {
        (userRepository.findById as any).mockResolvedValue(null);
        const next = vi.fn();
        await verficationController.sendVerification({ user: { id: "u1" } } as any, makeRes(), next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404, code: "user_not_found" }));
    });

    it("refuses to send for an already-verified email", async () => {
        (userRepository.findById as any).mockResolvedValue({ id: "u1", emailVerified: true });
        const next = vi.fn();
        await verficationController.sendVerification({ user: { id: "u1" } } as any, makeRes(), next);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400, code: "already_verified" }));
        expect(prisma.verificationToken.create).not.toHaveBeenCalled();
    });

    it("invalidates unused tokens, stores only the hash of a 1-hour token and emails the raw token", async () => {
        vi.useFakeTimers({ now: new Date("2026-03-01T10:00:00Z"), toFake: ["Date"] });
        try {
            (userRepository.findById as any).mockResolvedValue({ id: "u1", email: "a@b.co", emailVerified: false });
            const res = makeRes();

            await verficationController.sendVerification({ user: { id: "u1" } } as any, res, vi.fn());

            expect(prisma.verificationToken.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1", used: false } });
            const [, rawToken] = (emailService.SendVerificationEmail as any).mock.calls[0];
            expect(rawToken).toMatch(/^[0-9a-f]{64}$/);
            expect(emailService.SendVerificationEmail).toHaveBeenCalledWith("a@b.co", rawToken);
            expect(prisma.verificationToken.create).toHaveBeenCalledWith({
                data: { userId: "u1", token: sha256(rawToken), expiresAt: new Date("2026-03-01T11:00:00Z") },
            });
            expect(res.json).toHaveBeenCalledWith({ message: "Verification email sent" });
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("verficationController.verifyEmail", () => {
    beforeEach(() => vi.clearAllMocks());

    async function call(token?: string) {
        const res = makeRes();
        const next = vi.fn();
        await verficationController.verifyEmail({ query: token === undefined ? {} : { token } } as any, res, next);
        return { res, next };
    }

    it("requires a token", async () => {
        const { next } = await call();
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400, code: "invalid_request" }));
        expect(prisma.verificationToken.findUnique).not.toHaveBeenCalled();
    });

    it("looks the token up by its sha256 and rejects an unknown token", async () => {
        (prisma.verificationToken.findUnique as any).mockResolvedValue(null);
        const { next } = await call("raw");
        expect(prisma.verificationToken.findUnique).toHaveBeenCalledWith({
            where: { token: sha256("raw") },
            include: { user: true },
        });
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: "invalid_token" }));
    });

    it("rejects an already-used token", async () => {
        (prisma.verificationToken.findUnique as any).mockResolvedValue({
            id: "t1",
            userId: "u1",
            used: true,
            expiresAt: new Date(Date.now() + 1000),
        });
        const { next } = await call("raw");
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: "token_used" }));
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("rejects an expired token", async () => {
        (prisma.verificationToken.findUnique as any).mockResolvedValue({
            id: "t1",
            userId: "u1",
            used: false,
            expiresAt: new Date(Date.now() - 1000),
        });
        const { next } = await call("raw");
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: "token_expired" }));
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("marks the token used and the user verified in one transaction", async () => {
        (prisma.verificationToken.findUnique as any).mockResolvedValue({
            id: "t1",
            userId: "u1",
            used: false,
            expiresAt: new Date(Date.now() + 60_000),
        });

        const { res, next } = await call("raw");

        expect(next).not.toHaveBeenCalled();
        expect(prisma.verificationToken.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { used: true } });
        expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { emailVerified: true } });
        expect(prisma.$transaction).toHaveBeenCalledWith([
            { op: "token.update", a: { where: { id: "t1" }, data: { used: true } } },
            { op: "user.update", a: { where: { id: "u1" }, data: { emailVerified: true } } },
        ]);
        expect(res.json).toHaveBeenCalledWith({
            success: true,
            message: "Email verified successfully! You can now log in.",
        });
    });
});
