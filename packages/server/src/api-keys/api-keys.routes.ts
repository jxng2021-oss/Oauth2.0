import { Router } from "express";
import { apiKeyController } from "./api-keys.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireClient } from "../middleware/client.middleware.js";

// Mounted at /clients/:id/api-keys — mergeParams so req.params.id is visible here.
export const apiKeyRoutes = Router({ mergeParams: true });

apiKeyRoutes.use(authenticate, requireClient);

apiKeyRoutes.post("/", apiKeyController.create);
apiKeyRoutes.get("/", apiKeyController.list);
apiKeyRoutes.delete("/:apiKeyId", apiKeyController.revoke);
