import { Router } from "express";
import { workspaceController } from "./workspace.controller";
import { authenticate } from "../middleware/auth.middleware";
import { rateLimitByUser } from "../middleware/rate-limit.middleware";

export const workspaceRoutes = Router();

workspaceRoutes.post("/", authenticate, rateLimitByUser("api"), workspaceController.create);
workspaceRoutes.get("/mine", authenticate, workspaceController.listMine);
workspaceRoutes.get("/:id", authenticate, workspaceController.getOne);
workspaceRoutes.put("/:id", authenticate, rateLimitByUser("api"), workspaceController.update);
