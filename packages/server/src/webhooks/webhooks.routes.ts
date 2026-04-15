import { Router } from "express";
import { webhookController } from "./webhooks.controller";
import { authenticate } from "../middleware/auth.middleware";

export const webhookRoutes = Router();

webhookRoutes.use(authenticate);

webhookRoutes.post("/", webhookController.createSubscription);
webhookRoutes.get("/", webhookController.getSubscriptions);
webhookRoutes.put("/:id", webhookController.updateSubscriptions);
webhookRoutes.delete("/:id", webhookController.deleteSubscription);