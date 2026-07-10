import { Router } from "express";
import { clientSessionsController } from "./client-sessions.controller";
import { authenticate } from "../middleware/auth.middleware";
import { requireClient } from "../middleware/client.middleware";

// Mounted at /clients/:id/sessions — mergeParams so req.params.id is visible here.
export const clientSessionsRoutes = Router({ mergeParams: true });

clientSessionsRoutes.use(authenticate, requireClient);

clientSessionsRoutes.get("/", clientSessionsController.list);
clientSessionsRoutes.post("/:sessionId/revoke", clientSessionsController.revoke);
