import { Router } from "express";
import { clientSessionsController } from "./client-sessions.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireClient } from "../middleware/client.middleware.js";

// Mounted at /clients/:id/sessions — mergeParams so req.params.id is visible here.
export const clientSessionsRoutes = Router({ mergeParams: true });

clientSessionsRoutes.use(authenticate, requireClient);

clientSessionsRoutes.get("/", clientSessionsController.list);
clientSessionsRoutes.post("/:sessionId/revoke", clientSessionsController.revoke);
