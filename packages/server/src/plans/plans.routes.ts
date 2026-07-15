import { Router } from "express";
import { plansController } from "./plans.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";

export const plansRoutes = Router();

plansRoutes.get("/", authenticate, plansController.getAll);
