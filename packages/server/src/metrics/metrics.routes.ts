import { Router } from "express";
import { metricsController } from "./metrics.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireInternalAdmin } from "../middleware/admin-permission.middleware.js";
import { requireMetricsToken } from "./metrics-auth.middleware.js";

export const metricsRoute = Router();

metricsRoute.get("/", authenticate, requireInternalAdmin, metricsController.getMetrics);
metricsRoute.get("/prometheus", requireMetricsToken, metricsController.getPrometheusMetrics);
