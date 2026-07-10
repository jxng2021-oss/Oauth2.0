import { Router } from "express";
import { plansController } from "./plans.controller";
import { authenticate } from "../middleware/auth.middleware";

export const plansRoutes = Router();

plansRoutes.get("/", authenticate, plansController.getAll);
