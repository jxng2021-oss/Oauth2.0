import { Router } from "express";
import { metricsController } from "./metrics.controller.js";
import { authenticate, requireAdmin } from "../middleware/auth.middleware.js";

export const metricsRoute = Router();

metricsRoute.get("/", authenticate, requireAdmin, metricsController.getMetrics);
metricsRoute.get("/prometheus", metricsController.getPrometheusMetrics);