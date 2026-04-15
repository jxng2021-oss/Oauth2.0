import { Request, Response, NextFunction } from "express";
import { webhookRepository } from "./webhooks.repository";
import { webhookService } from "./webhooks.service";
import { AppError } from "../middleware/error.middleware";
import crypto from "crypto"

export const webhookController = {

    async createSubscription(req: Request, res: Response, next: NextFunction) {

        try {

            const { url, events } = req.body;

            if (!url || !events || !Array.isArray(events)) {
                throw new AppError(400, "invalid_request", "url and events array required");
            }

            const secret = crypto.randomBytes(32).toString('hex');

            const subscripton = await webhookRepository.create({
                url,
                events,
                secret,
                ownerId: req.user!.id,
            });

            res.status(201).json({
                ...subscripton,
                secret, // only shown once
            })
        } catch (err) {
            next(err);
        }
    },

    async getSubscriptions(req: Request, res: Response, next: NextFunction) {

        try {

            const subscriptons = await webhookRepository.findByOwner(req.user!.id);
            res.json(subscriptons);
        } catch (err) {
            next(err);
        }
    },

    async updateSubscriptions(req: Request, res: Response, next: NextFunction) {

        try {

            const { id } = req.params;
            const updates = req.body;

            const subscripton = await webhookRepository.update(id as string, updates);
            res.json(subscripton);
        } catch (err) {
            next(err);
        }
    },

    async deleteSubscription(req: Request, res: Response, next: NextFunction) {

        try {

            const { id } = req.params;
            await webhookRepository.delete(id as string);

            res.json({ message: "Webhook subscription deleted" });
        } catch (err) {
            next(err);
        }
    },
};