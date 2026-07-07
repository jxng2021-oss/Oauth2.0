import { Router } from "express";
import { webhookController } from "./webhooks.controller";
import { authenticate } from "../middleware/auth.middleware";
import { requireClient } from "../middleware/client.middleware";

// Mounted at /clients/:id/webhooks — mergeParams so req.params.id is visible here.
export const webhookRoutes = Router({ mergeParams: true });

webhookRoutes.use(authenticate, requireClient);

webhookRoutes.post("/", webhookController.createSubscription);
webhookRoutes.get("/", webhookController.getSubscriptions);
webhookRoutes.put("/:webhookId", webhookController.updateSubscriptions);
webhookRoutes.delete("/:webhookId", webhookController.deleteSubscription);
