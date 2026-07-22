import { prisma } from "../lib/prisma.js";
export const passkeyRepository = {
    async findByUserId(userId) {
        return prisma.passkeyCredential.findMany({
            where: { userId },
            orderBy: { createdAt: "desc" },
        });
    },
    async findByCredentialId(credentialId) {
        return prisma.passkeyCredential.findUnique({ where: { credentialId } });
    },
    async findById(id) {
        return prisma.passkeyCredential.findUnique({ where: { id } });
    },
    async countByUserId(userId) {
        return prisma.passkeyCredential.count({ where: { userId } });
    },
    async create(data) {
        return prisma.passkeyCredential.create({ data });
    },
    async updateCounter(id, counter) {
        await prisma.passkeyCredential.update({
            where: { id },
            data: { counter, lastUsedAt: new Date() },
        });
    },
    async delete(id) {
        await prisma.passkeyCredential.delete({ where: { id } });
    },
};
