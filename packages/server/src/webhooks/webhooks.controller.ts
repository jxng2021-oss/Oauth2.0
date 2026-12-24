import { Request, Response, NextFunction } from "express";
import { webhookRepository } from "./webhooks.repository.js";
import { AppError } from "../middleware/error.middleware.js";
import { auditService } from "../audit/audit.service.js";
import type { WebhookEvent } from "./webhooks.types.js";
import { packWebhookSecret } from "./webhooks.service.js";
import crypto from "crypto";

const VALID_EVENTS: WebhookEvent[] = [
    "user.created",
    "user.updated",
    "user.deleted",
    "user.login",
    "user.logout",
    "token.issued",
    "token.revoked",
    "token.refreshed",
    "consent.granted",
    "consent.revoked",
    "consent.suspended",
    "consent.unsuspended",
    "consent.deleted",
    "application.created",
    "application.updated",
    "application.deleted",
];

export const webhookController = {
    async createSubscription(req: Request, res: Response, next: NextFunction) {
        try {
            const oauthClientId = req.params.id as string;
            const { name, description, url, events } = req.body;

            if (!name || !url || !events || !Array.isArray(events) || events.length === 0) {
                throw new AppError(400, "invalid_request", "name, url, and a non-empty events array are required");
            }

            if (!events.every((e) => VALID_EVENTS.includes(e))) {
                throw new AppError(400, "invalid_request", "One or more event types are invalid");
            }

            const secret = crypto.randomBytes(32).toString("hex");

            const subscription = await webhookRepository.create({
                name,
                description,
                url,
                events,
                secret: packWebhookSecret(secret),
                ownerId: req.user!.id,
                oauthClientId,
            });

            await auditService.logWebhookCreated(
                req.user!.id,
                subscription.id,
                oauthClientId,
                req.ip,
                req.get("User-Agent")
            );

            res.status(201).json({
                ...subscription,
                secret, // only shown once — the raw value, not the encrypted one just persisted
            });
        } catch (err) {
            next(err);
        }
    },

    async getSubscriptions(req: Request, res: Response, next: NextFunction) {
        try {
            const oauthClientId = req.params.id as string;
            const subscriptions = await webhookRepository.findByClient(oauthClientId);

            // Lean projection — the list page never renders secret/ownerId/oauthClientId, and
            // isActive is always true here since findByClient already filters on it.
            res.json(
                subscriptions.map(({ secret, ownerId, oauthClientId: _oauthClientId, isActive, ...rest }) => rest)
            );
        } catch (err) {
            next(err);
        }
    },

    async updateSubscriptions(req: Request, res: Response, next: NextFunction) {
        try {
            const oauthClientId = req.params.id as string;
            const { webhookId } = req.params;
            const existing = await webhookRepository.findById(webhookId as string);

            if (!existing || existing.ownerId !== req.user!.id || existing.oauthClientId !== oauthClientId) {
                throw new AppError(404, "not_found", "Webhook not found");
            }

            const { name, description, url, events } = req.body;

            if (
                events &&
                (!Array.isArray(events) || !events.every((e: string) => VALID_EVENTS.includes(e as WebhookEvent)))
            ) {
                throw new AppError(400, "invalid_request", "One or more event types are invalid");
            }

            const subscription = await webhookRepository.update(webhookId as string, {
                name,
                description,
                url,
                events,
            });
            await auditService.logWebhookUpdated(
                req.user!.id,
                webhookId as string,
                oauthClientId,
                req.ip,
                req.get("User-Agent")
            );

            const { secret, ...rest } = subscription;
            res.json(rest);
        } catch (err) {
            next(err);
        }
    },

    async deleteSubscription(req: Request, res: Response, next: NextFunction) {
        try {
            const oauthClientId = req.params.id as string;
            const { webhookId } = req.params;
            const existing = await webhookRepository.findById(webhookId as string);

            if (!existing || existing.ownerId !== req.user!.id || existing.oauthClientId !== oauthClientId) {
                throw new AppError(404, "not_found", "Webhook not found");
            }

            await webhookRepository.delete(webhookId as string);
            await auditService.logWebhookDeleted(
                req.user!.id,
                webhookId as string,
                oauthClientId,
                req.ip,
                req.get("User-Agent")
            );

            res.json({ message: "Webhook subscription deleted" });
        } catch (err) {
            next(err);
        }
    },
};
