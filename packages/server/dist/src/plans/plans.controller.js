import { plansService } from "./plans.service.js";
export const plansController = {
    async getAll(req, res, next) {
        try {
            const result = await plansService.getAll();
            res.json(result);
        }
        catch (err) {
            next(err);
        }
    },
};
