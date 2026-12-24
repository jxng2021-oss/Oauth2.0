import { Router } from "express";
import { auditController } from "./audit.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireWorkspace } from "../middleware/workspace.middleware.js";

export const auditRoutes = Router();

// The platform-wide, cross-tenant admin view of audit logs (formerly GET /, /today, /stats,
// /user/:userId, /client/:clientId, /correlation/:correlationId, gated by requireInternalAdmin)
// was removed by Ticket SEC-004 (docs/security/SECURITY-REMEDIATION-BACKLOG.md, Finding
// TENANT-03) — it duplicated /internal-admin/audit-logs (requirePermission
// "authcore.audit_logs.read"), which is now the single, exclusively-used code path for that
// capability. Confirmed via a full grep of apps/** and packages/authcore-sdk that no first-party
// frontend or the SDK ever called any of the removed routes.
auditRoutes.get("/mine", authenticate, requireWorkspace, auditController.getMyLog);
auditRoutes.get("/usage-summary", authenticate, requireWorkspace, auditController.getUsageSummary);
auditRoutes.get("/mine/client/:clientId", authenticate, auditController.getMyClientEvents);
