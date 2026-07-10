import { prisma } from "../lib/prisma";
import { normalizeEmail } from "../lib/email";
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
    async incrementFailedLogins(id) {
        return prisma.user.update({
            where: { id },
            data: { failedLoginAttempts: { increment: 1 } },
        });
    },
    async resetFailedLogin(id) {
        await prisma.user.update({
            where: { id },
            data: { failedLoginAttempts: 0, lockedUntil: null },
        });
    },
    async lockAccount(id, until) {
        await prisma.user.update({
            where: { id },
            data: { lockedUntil: until, failedLoginAttempts: 0 },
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
