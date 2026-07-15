import { Router } from "express";
import { auditController } from "./audit.controller.js";
import { authenticate, requireAdmin } from "../middleware/auth.middleware.js";
import { requireWorkspace } from "../middleware/workspace.middleware.js";

export const auditRoutes = Router();

auditRoutes.get("/mine", authenticate, requireWorkspace, auditController.getMyLog);
auditRoutes.get("/usage-summary", authenticate, requireWorkspace, auditController.getUsageSummary);
auditRoutes.get("/mine/client/:clientId", authenticate, auditController.getMyClientEvents);

// All audit routes are admin only
auditRoutes.use(authenticate, requireAdmin);

auditRoutes.get("/", auditController.getLogs);
auditRoutes.get("/today", auditController.getToday);
auditRoutes.get("/stats", auditController.getStats);
auditRoutes.get("/user/:userId", auditController.getByUser);
auditRoutes.get("/client/:clientId", auditController.getByClient);
auditRoutes.get("/correlation/:correlationId", auditController.getByCorrelationId);