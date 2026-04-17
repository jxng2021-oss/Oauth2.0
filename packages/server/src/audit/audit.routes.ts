import { Router } from "express";
import { auditController } from "./audit.controller";
import { authenticate, requireAdmin } from "../middleware/auth.middleware";

export const auditRoutes = Router();

auditRoutes.get("/mine", authenticate, auditController.getMyLog);

// All audit routes are admin only
auditRoutes.use(authenticate, requireAdmin);

auditRoutes.get("/", auditController.getLogs);
auditRoutes.get("/today", auditController.getToday);
auditRoutes.get("/stats", auditController.getStats);
auditRoutes.get("/user/:userId", auditController.getByUser);
auditRoutes.get("/client/:clientId", auditController.getByClient);