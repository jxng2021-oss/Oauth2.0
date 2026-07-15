import { plansRepository } from "./plans.repository.js";

export interface PlanPricing {
    key: string;
    priceMonthly: number | null;
    priceAnnual: number | null;
}

// Keyed by plan key, then by the comparison-table row's featureKey — matches the shape
// apps/authcore-console's /upgrade page merges over its static PLANS/COMPARISON labels.
export interface PlansResponse {
    plans: PlanPricing[];
    features: Record<string, Record<string, string>>;
}

export const plansService = {

    async getAll(): Promise<PlansResponse> {

        const plans = await plansRepository.findAllWithFeatures();

        const features: Record<string, Record<string, string>> = {};

        for (const plan of plans) {
            features[plan.key] = {};
            for (const featureValue of plan.featureValues) {
                features[plan.key][featureValue.featureKey] = featureValue.value;
            }
        }

        return {
            plans: plans.map((plan) => ({
                key: plan.key,
                priceMonthly: plan.priceMonthly,
                priceAnnual: plan.priceAnnual,
            })),
            features,
        };
    },
};
