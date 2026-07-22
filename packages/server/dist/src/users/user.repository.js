import { prisma } from "../lib/prisma.js";
import { normalizeEmail } from "../lib/email.js";
export const userRepository = {
    async create(data) {
        return prisma.user.create({ data: { ...data, email: normalizeEmail(data.email) } });
    },
    async findById(id) {
        return prisma.user.findUnique({ where: { id } });
    },
    async findByEmail(email) {
        return prisma.user.findUnique({ where: { email: normalizeEmail(email) } });
    },
    async findByUserName(username) {
        return prisma.user.findUnique({ where: { username } });
    },
    async update(id, data) {
        return prisma.user.update({ where: { id }, data });
    },
    // ip is optional and, when provided, appended to failedLoginIps (Finding AUTH-05, Ticket
    // SEC-025) — lets validateCredentials distinguish a single-device legitimate user from a
    // distributed attacker spraying guesses across many source IPs.
    async incrementFailedLogins(id, ip) {
        return prisma.user.update({
            where: { id },
            data: {
                failedLoginAttempts: { increment: 1 },
                ...(ip ? { failedLoginIps: { push: ip } } : {}),
            },
        });
    },
    async resetFailedLogin(id) {
        await prisma.user.update({
            where: { id },
            data: { failedLoginAttempts: 0, lockedUntil: null, failedLoginIps: [] },
        });
    },
    async lockAccount(id, until) {
        await prisma.user.update({
            where: { id },
            data: { lockedUntil: until, failedLoginAttempts: 0, failedLoginIps: [] },
        });
    },
    async searchUsers(query) {
        return prisma.user.findMany({
            where: {
                OR: [
                    { email: { contains: query, mode: "insensitive" } },
                    { givenName: { contains: query, mode: "insensitive" } },
                    { familyName: { contains: query, mode: "insensitive" } },
                ],
            },
            take: 20,
        });
    },
};
