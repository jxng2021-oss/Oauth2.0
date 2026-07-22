import { prisma } from "../lib/prisma.js";
export const plansRepository = {
    async findAllWithFeatures() {
        return prisma.plan.findMany({
            orderBy: { sortOrder: "asc" },
            include: { featureValues: true },
        });
    },
    async findById(id) {
        return prisma.plan.findUnique({ where: { id } });
    },
    async findByIdWithFeatures(id) {
        return prisma.plan.findUnique({ where: { id }, include: { featureValues: true } });
    },
    async updatePricing(id, data) {
        return prisma.plan.update({ where: { id }, data });
    },
    async upsertFeatureValue(planId, featureKey, value) {
        return prisma.planFeatureValue.upsert({
            where: { planId_featureKey: { planId, featureKey } },
            update: { value },
            create: { planId, featureKey, value },
        });
    },
};
