import { Router } from "express";
import { sessionController } from "./session.controller";
import { authenticate } from "../middleware/auth.middleware";

export const sessionRoutes = Router();

sessionRoutes.use(authenticate);

sessionRoutes.get("/", sessionController.getSessions);
sessionRoutes.delete("/:sessionToken", sessionController.revokeSession);
sessionRoutes.delete("/revoke-all-sessions", sessionController.revokeAllSessions);