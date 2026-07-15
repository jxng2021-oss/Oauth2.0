import { Router } from "express";
import { webhookController } from "./webhooks.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireClient } from "../middleware/client.middleware.js";

// Mounted at /clients/:id/webhooks — mergeParams so req.params.id is visible here.
export const webhookRoutes = Router({ mergeParams: true });

webhookRoutes.use(authenticate, requireClient);

webhookRoutes.post("/", webhookController.createSubscription);
webhookRoutes.get("/", webhookController.getSubscriptions);
webhookRoutes.put("/:webhookId", webhookController.updateSubscriptions);
webhookRoutes.delete("/:webhookId", webhookController.deleteSubscription);
