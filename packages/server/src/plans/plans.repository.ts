import { prisma } from "../lib/prisma.js";
import type { Plan, PlanFeatureValue } from "../generated/prisma/client.js";

export type PlanWithFeatures = Plan & { featureValues: PlanFeatureValue[] };

export const plansRepository = {

    async findAllWithFeatures(): Promise<PlanWithFeatures[]> {
        return prisma.plan.findMany({
            orderBy: { sortOrder: "asc" },
            include: { featureValues: true },
        });
    },

    async findById(id: string): Promise<Plan | null> {
        return prisma.plan.findUnique({ where: { id } });
    },

    async findByIdWithFeatures(id: string): Promise<PlanWithFeatures | null> {
        return prisma.plan.findUnique({ where: { id }, include: { featureValues: true } });
    },

    async updatePricing(id: string, data: { priceMonthly: number | null; priceAnnual: number | null }): Promise<Plan> {
        return prisma.plan.update({ where: { id }, data });
    },

    async upsertFeatureValue(planId: string, featureKey: string, value: string): Promise<PlanFeatureValue> {
        return prisma.planFeatureValue.upsert({
            where: { planId_featureKey: { planId, featureKey } },
            update: { value },
            create: { planId, featureKey, value },
        });
    },
};
