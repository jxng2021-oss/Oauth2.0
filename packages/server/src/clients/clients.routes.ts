import { Router } from "express";
import { clientController } from "./client.controller";
import { authenticate,requireAdmin } from "../middleware/auth.middleware";
import { rateLimitByUser, rateLimitByIp } from "../middleware/rate-limit.middleware";

export const clientRoutes = Router();

// Authenticated (owner)
clientRoutes.post("/", authenticate, rateLimitByUser("api"), clientController.register);
clientRoutes.get("/mine", authenticate, clientController.listMine);
clientRoutes.get("/:id", authenticate, clientController.getOne);
clientRoutes.put("/:id", authenticate, rateLimitByUser("api"), clientController.update);
clientRoutes.post("/:id/rotate-secret", authenticate, rateLimitByUser("sensitive"), clientController.rotateSecret);
clientRoutes.delete("/:id", authenticate, clientController.deactivate);

// Admin
clientRoutes.get("/", authenticate, requireAdmin, clientController.listAll);