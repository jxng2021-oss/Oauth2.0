import { plansRepository, type PlanWithFeatures } from "../plans/plans.repository.js";
import { AppError } from "../middleware/error.middleware.js";

export interface UpdatePlanInput {
    priceMonthly?: number | null;
    priceAnnual?: number | null;
    features?: Record<string, string>;
}

export const internalAdminPlansService = {

    async list(): Promise<PlanWithFeatures[]> {
        return plansRepository.findAllWithFeatures();
    },

    async update(planId: string, data: UpdatePlanInput): Promise<PlanWithFeatures> {

        const plan = await plansRepository.findById(planId);

        if (!plan) {
            throw new AppError(404, "plan_not_found", "Plan not found");
        }

        if (data.priceMonthly !== undefined || data.priceAnnual !== undefined) {
            await plansRepository.updatePricing(planId, {
                priceMonthly: data.priceMonthly !== undefined ? data.priceMonthly : plan.priceMonthly,
                priceAnnual: data.priceAnnual !== undefined ? data.priceAnnual : plan.priceAnnual,
            });
        }

        if (data.features) {
            for (const [featureKey, value] of Object.entries(data.features)) {
                await plansRepository.upsertFeatureValue(planId, featureKey, value);
            }
        }

        return (await plansRepository.findByIdWithFeatures(planId))!;
    },
};
