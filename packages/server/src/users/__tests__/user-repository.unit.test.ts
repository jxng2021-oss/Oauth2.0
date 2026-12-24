import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Unit coverage for user.repository.ts — verifies emails are normalised on write and lookup,
 * and the exact Prisma updates behind failed-login counting, lockout and reset.
 */

vi.mock("../../lib/prisma.js", () => ({
    prisma: { user: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), findMany: vi.fn() } },
}));

import { userRepository } from "../user.repository.js";
import { prisma } from "../../lib/prisma.js";

const user = prisma.user as any;

describe("userRepository", () => {
    beforeEach(() => vi.clearAllMocks());

    it("create stores the email trimmed and lower-cased", async () => {
        await userRepository.create({ email: "  Bob@Example.COM ", passwordHash: "h", username: "bob" });
        expect(user.create).toHaveBeenCalledWith({
            data: { email: "bob@example.com", passwordHash: "h", username: "bob" },
        });
    });

    it("findByEmail looks up the normalised email so case differences match the same account", async () => {
        await userRepository.findByEmail("Bob@Example.com");
        expect(user.findUnique).toHaveBeenCalledWith({ where: { email: "bob@example.com" } });
    });

    it("findById and findByUserName query by their unique keys", async () => {
        await userRepository.findById("u1");
        await userRepository.findByUserName("bob");
        expect(user.findUnique).toHaveBeenNthCalledWith(1, { where: { id: "u1" } });
        expect(user.findUnique).toHaveBeenNthCalledWith(2, { where: { username: "bob" } });
    });

    it("update writes the given fields for the user", async () => {
        await userRepository.update("u1", { givenName: "B" } as any);
        expect(user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { givenName: "B" } });
    });

    it("incrementFailedLogins records the source IP when provided", async () => {
        await userRepository.incrementFailedLogins("u1", "9.9.9.9");
        expect(user.update).toHaveBeenCalledWith({
            where: { id: "u1" },
            data: { failedLoginAttempts: { increment: 1 }, failedLoginIps: { push: "9.9.9.9" } },
        });
    });

    it("incrementFailedLogins without an IP only increments the counter", async () => {
        await userRepository.incrementFailedLogins("u1");
        expect(user.update).toHaveBeenCalledWith({
            where: { id: "u1" },
            data: { failedLoginAttempts: { increment: 1 } },
        });
    });

    it("resetFailedLogin clears the counter, the lock and the IP history", async () => {
        await userRepository.resetFailedLogin("u1");
        expect(user.update).toHaveBeenCalledWith({
            where: { id: "u1" },
            data: { failedLoginAttempts: 0, lockedUntil: null, failedLoginIps: [] },
        });
    });

    it("lockAccount sets lockedUntil and restarts the failure window", async () => {
        const until = new Date("2026-01-01T00:30:00Z");
        await userRepository.lockAccount("u1", until);
        expect(user.update).toHaveBeenCalledWith({
            where: { id: "u1" },
            data: { lockedUntil: until, failedLoginAttempts: 0, failedLoginIps: [] },
        });
    });

    it("searchUsers matches email or names case-insensitively, capped at 20 results", async () => {
        await userRepository.searchUsers("ali");
        expect(user.findMany).toHaveBeenCalledWith({
            where: {
                OR: [
                    { email: { contains: "ali", mode: "insensitive" } },
                    { givenName: { contains: "ali", mode: "insensitive" } },
                    { familyName: { contains: "ali", mode: "insensitive" } },
                ],
            },
            take: 20,
        });
    });
});
