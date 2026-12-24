import { Router } from "express";
import { sessionController } from "./session.controller.js";
import { authenticate } from "../middleware/auth.middleware.js";

export const sessionRoutes = Router();

sessionRoutes.use(authenticate);

sessionRoutes.get("/", sessionController.getSessions);
sessionRoutes.delete("/others", sessionController.revokeAllOtherSessions);
sessionRoutes.delete("/revoke-all-sessions", sessionController.revokeAllSessions);
sessionRoutes.delete("/:sessionToken", sessionController.revokeSession);
