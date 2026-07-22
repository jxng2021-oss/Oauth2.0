import { plansRepository } from "./plans.repository.js";
export const plansService = {
    async getAll() {
        const plans = await plansRepository.findAllWithFeatures();
        const features = {};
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
